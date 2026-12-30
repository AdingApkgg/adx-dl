//! P0 experimental logic-only decoder. Freestanding, no external dependencies.
//! One WASM instance per worker. Never consume any output unless decode returns > 0.
#![no_std]
use core::{
    panic::PanicInfo,
    ptr::{addr_of, addr_of_mut},
    slice,
};
#[panic_handler]
fn panic(_: &PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

const SIZE: usize = 262144;
const MAX: u32 = 0x00ff_ffff;
const DELTAS: [u32; 7] = [0, 24, 48, 96, 192, 32, 72];
static mut INPUT: [u8; SIZE] = [0; SIZE];
static mut OUTPUT: [u32; SIZE * 5] = [0; SIZE * 5];

#[no_mangle]
pub extern "C" fn input_ptr() -> *mut u8 {
    addr_of_mut!(INPUT).cast()
}
#[no_mangle]
pub extern "C" fn output_ptr() -> *mut u32 {
    addr_of_mut!(OUTPUT).cast()
}
#[no_mangle]
pub extern "C" fn decode(len: usize) -> usize {
    if len == 0 || len > SIZE {
        return 0;
    }
    // Non-reentrant, single-threaded WASM. No host calls occur inside this function.
    let src = unsafe { slice::from_raw_parts(addr_of!(INPUT).cast::<u8>(), len) };
    let dst = unsafe { slice::from_raw_parts_mut(output_ptr(), SIZE * 5) };
    let mut r = Reader {
        src,
        dst,
        pos: 0,
        used: 0,
    };
    if r.read_all().is_some() {
        r.used
    } else {
        0
    }
}
struct Reader<'a> {
    src: &'a [u8],
    dst: &'a mut [u32],
    pos: usize,
    used: usize,
}
fn gcd(mut a: u32, mut b: u32) -> u32 {
    while b != 0 {
        let r = a % b;
        a = b;
        b = r;
    }
    a
}
fn ensure(ok: bool) -> Option<()> {
    if ok {
        Some(())
    } else {
        None
    }
}
impl<'a> Reader<'a> {
    fn next(&mut self) -> Option<u32> {
        let v = *self.src.get(self.pos)?;
        self.pos += 1;
        Some(v as u32)
    }
    fn emit(&mut self, x: u32) -> Option<()> {
        *self.dst.get_mut(self.used)? = x;
        self.used += 1;
        Some(())
    }
    fn var(&mut self, limit: u32) -> Option<u32> {
        let mut v = 0u32;
        for j in 0..5 {
            let b = self.next()?;
            if j == 4 && b > 15 {
                return None;
            }
            v |= (b & 127) << (7 * j);
            if b < 128 {
                ensure((j == 0 || b != 0) && v <= limit)?;
                return Some(v);
            }
        }
        None
    }
    fn bpm(&mut self) -> Option<u32> {
        let v = self.var(5000000)?;
        ensure(v >= 1000)?;
        Some(v)
    }
    fn q(&mut self) -> Option<[u32; 3]> {
        let v = self.var(MAX + 1)?;
        if v > 0 {
            return Some([v - 1, 0, 1]);
        }
        let w = self.var(MAX)?;
        let n = self.var(6250000)?;
        let d = self.var(6250000)?;
        ensure(n > 0 && n < d && gcd(n, d) == 1)?;
        Some([w, n, d])
    }
    fn write_q(&mut self, q: [u32; 3]) -> Option<()> {
        self.emit(q[0])?;
        self.emit(q[1])?;
        self.emit(q[2])?;
        Some(())
    }
    fn slides(&mut self, p: u32, flags: u32) -> Option<()> {
        let m = self.var(64)?;
        ensure(m > 0 && (flags != 8 || m == 1))?;
        self.emit(m)?;
        let mut prev: &[u8] = &[];
        for _ in 0..m {
            let from = self.pos;
            let c = self.var(2047)?;
            let size = (c >> 3) + 1;
            let split = c & 4 != 0;
            ensure(!split || size > 1)?;
            let wait = if c & 2 != 0 {
                let q = self.q()?;
                ensure(q != [96, 0, 1])?;
                q
            } else {
                [96, 0, 1]
            };
            self.emit((c & 1) + 2 * (split as u32))?;
            self.write_q(wait)?;
            self.emit(size)?;
            let seg_at = self.used;
            self.used = self.used.checked_add(size as usize)?;
            ensure(self.used <= self.dst.len())?;
            for _ in 0..(if split { size } else { 1 }) {
                let q = self.q()?;
                self.write_q(q)?;
            }
            let mut cur = p;
            for j in 0..size {
                let mut z = self.next()?;
                let op = z >> 3;
                let dest = z & 7;
                ensure(op < 13 && op != 3)?;
                if op == 11 {
                    let mid = self.next()?;
                    let diff = (dest + 8 - cur) % 8;
                    ensure(
                        (mid == (cur + 6) % 8 && (1..=4).contains(&diff))
                            || (mid == (cur + 2) % 8 && (4..=7).contains(&diff)),
                    )?;
                    z |= (mid + 1) << 8;
                }
                cur = dest;
                self.dst[seg_at + j as usize] = z;
            }
            let part = &self.src[from..self.pos];
            ensure(prev <= part)?;
            prev = part;
        }
        Some(())
    }
    fn read_all(&mut self) -> Option<()> {
        let mut b = self.bpm()?;
        self.emit(b)?;
        let mut t = 0u32;
        let mut any = false;
        let mut prev: Option<(u32, &[u8])> = None;
        while self.pos < self.src.len() {
            let byte = self.next()?;
            let tag = byte & 31;
            let dc = byte >> 5;
            let dt = if dc == 7 {
                let v = self.var(MAX)?;
                ensure(!DELTAS.contains(&v))?;
                v
            } else {
                DELTAS[dc as usize]
            };
            t = t.checked_add(dt)?;
            ensure(t <= MAX)?;
            self.emit(t)?;
            if tag == 28 {
                ensure(dt != 0)?;
                let x = self.bpm()?;
                ensure(x != b)?;
                b = x;
                self.emit(0)?;
                self.emit(b)?;
                prev = None;
                continue;
            }
            let from = self.pos;
            let (k, p, f) = match tag {
                0..=23 => (tag / 8 + 1, tag % 8, 0),
                24..=26 => {
                    let x = self.next()?;
                    let f = x >> 3;
                    ensure(
                        f > 0
                            && match tag {
                                24 => f < 12,
                                25 => f < 4,
                                _ => f < 8 || f == 8 || f == 12,
                            },
                    )?;
                    (tag - 23, x & 7, f)
                }
                27 => {
                    let x = self.next()?;
                    ensure((x & 63) <= 32)?;
                    (4 + ((x >> 6) & 1), x & 63, x >> 7)
                }
                _ => return None,
            };
            self.emit(k)?;
            self.emit(p)?;
            self.emit(f)?;
            match k {
                2 | 5 => {
                    let q = self.q()?;
                    self.write_q(q)?;
                }
                3 => self.slides(p, f)?,
                _ => {}
            }
            let row = (tag, &self.src[from..self.pos]);
            if dt == 0 {
                if let Some(x) = prev {
                    ensure(x <= row)?;
                }
            }
            prev = Some(row);
            any = true;
        }
        // The host validates trailing tempos on the exact rational timeline.
        ensure(any)
    }
}
