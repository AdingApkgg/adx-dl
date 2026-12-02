import {afterEach,beforeEach,expect,test,vi} from "vitest";
import {act,fireEvent,render,screen,within} from "@testing-library/react";
import {MemoryRouter} from "react-router";
import type {DownloadSnapshot} from "@/client/downloads/store";
import type {DownloadJob} from "@/client/downloads/persistence";
import {downloadJobView,downloadQueueView,canSaveDownloadItem} from "@/client/downloads/presentation";
import Downloads from "@/client/routes/downloads";
import { ChartDownloadAction } from "@/client/components/chart-download-action";
import {DownloadAddButton,DownloadDock} from "@/client/components/download-actions";
import {m} from "@/paraglide/messages.js";
import { publicB2FileUrl } from "@/shared/downloads";
const fixture=vi.hoisted(()=>({snapshot:null as unknown as DownloadSnapshot,store:{clear:vi.fn(async()=>{}),pauseAll:vi.fn(),pause:vi.fn(),resume:vi.fn(),cancel:vi.fn(async()=>{}),saveItem:vi.fn(async()=>{}),saveCollection:vi.fn(async()=>{}),saveDirectory:vi.fn(async()=>{}),enqueue:vi.fn(async()=>true)}}));
vi.mock("@/client/downloads/provider",()=>({useDownloads:()=>fixture}));
const job=(id:string,status:DownloadJob['items'][number]['status'],state:DownloadJob['state']):DownloadJob=>({id,scope:"alice",createdAt:Date.parse('2026-10-21T00:00:00Z'),mode:"files",state,items:[{publicId:id,versionId:"12345678-1234-4234-8234-123456789abc",size:100,received:status==='ready'?100:25,sha256:'a'.repeat(64),url:`/api/v1/charts/${id}/download?expectedVersion=12345678-1234-4234-8234-123456789abc`,status}]});
beforeEach(()=>{vi.clearAllMocks();fixture.snapshot={scope:'alice',jobs:[],history:[],persistent:true,busy:false,failure:null};});
afterEach(()=>vi.unstubAllGlobals());
test("mixed download stages expose honest counts and only relevant pause, retry and save controls",()=>{
 fixture.snapshot.jobs=[job('1','fetching','running'),job('2','ready','ready'),job('3','failed','ready')];
 expect(downloadQueueView(fixture.snapshot.jobs)).toMatchObject({active:1,ready:1,attention:1});
 render(<MemoryRouter><Downloads/></MemoryRouter>);
 const articles=within(screen.getByRole('region',{name:m.ui_download_queue()})).getAllByRole('article');
 expect(within(articles[0]!).getByRole('status').querySelector('svg')).toBeNull();
 expect(within(articles[1]!).getByRole('status').querySelector('svg')).not.toBeNull();
 expect(within(articles[2]!).getByRole('status').querySelector('svg')).toBeNull();
 expect(within(articles[0]!).getByRole('button',{name:m.download_pause()})).toBeTruthy();
 expect(within(articles[1]!).queryByRole('button',{name:m.download_pause()})).toBeNull();
 expect(within(articles[1]!).queryByRole('button',{name:m.download_resume()})).toBeNull();
 expect((within(articles[1]!).getByRole('button',{name:m.download_save_original()}) as HTMLButtonElement).disabled).toBe(false);
 fireEvent.click(within(articles[2]!).getByRole('button',{name:m.download_resume()}));expect(fixture.store.resume).toHaveBeenCalledWith('3');
});
test("budget and nonpersistent native save fallbacks stay usable without pretending a file is verified",()=>{
 const failed=job('1','failed','failed');expect(canSaveDownloadItem(failed.items[0]!,failed,false,false)).toBe(true);
 expect(canSaveDownloadItem(failed.items[0]!,failed,true,true)).toBe(false);
 failed.warning='budget';expect(canSaveDownloadItem(failed.items[0]!,failed,true,true)).toBe(true);
 expect(downloadJobView(failed).allReady).toBe(false);
 const mixed=job('2','changed','ready');mixed.items.push({...job('3','ready','ready').items[0]!});
 expect(downloadJobView(mixed)).toMatchObject({readyCount:1,allReady:false,needsAttention:true,canResume:true});
});
test("clearing device records requires confirmation and history describes a save request",async()=>{
 fixture.snapshot.history=[{id:'history',scope:'alice',finishedAt:Date.parse('2026-10-21T00:00:00Z'),publicIds:['1','2']}];render(<MemoryRouter><Downloads/></MemoryRouter>);
 expect(screen.getByText(m.ui_download_history_hint())).toBeTruthy();expect(document.querySelector('time')?.dateTime).toBe('2026-10-21T00:00:00.000Z');
 fireEvent.click(screen.getByRole('button',{name:m.download_clear()}));expect(fixture.store.clear).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:m.ui_download_keep()}));expect(fixture.store.clear).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:m.download_clear()}));await act(async()=>{fireEvent.click(screen.getByRole('button',{name:m.ui_download_clear_confirm()}));});expect(fixture.store.clear).toHaveBeenCalledOnce();
});
test("download dock exposes overall progress on other pages and is absent on the download page",()=>{
 fixture.snapshot.jobs=[job('1','fetching','running')];const result=render(<MemoryRouter initialEntries={['/charts']}><DownloadDock/></MemoryRouter>);
 const progress = screen.getByRole('progressbar',{name:m.ui_download_overall_progress()});
 expect(progress.getAttribute('aria-valuenow')).toBe('25');
 expect(progress.getAttribute('aria-valuemax')).toBe('100');
 result.unmount();render(<MemoryRouter initialEntries={['/ja/downloads']}><DownloadDock/></MemoryRouter>);expect(screen.queryByRole('complementary')).toBeNull();
});
test("download plan can be dismissed without starting a task and oversized selections stay blocked",async()=>{
 const plan=job('1','queued','queued').items[0]!,{status:_status,received:_received,...item}=plan;
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({items:[item]})));
 const result=render(<MemoryRouter><DownloadAddButton publicIds={['1']}/></MemoryRouter>);
 fireEvent.click(screen.getByRole('button',{name:m.download_add()}));await screen.findByRole('button',{name:m.download_confirm()});fireEvent.click(screen.getByRole('button',{name:m.ui_download_cancel_plan()}));
 expect(screen.queryByRole('button',{name:m.download_confirm()})).toBeNull();expect(fixture.store.enqueue).not.toHaveBeenCalled();
 result.unmount();render(<MemoryRouter><DownloadAddButton publicIds={Array.from({length:51},(_,i)=>String(i+1))}/></MemoryRouter>);
 expect((screen.getByRole('button',{name:m.download_add()}) as HTMLButtonElement).disabled).toBe(true);expect(screen.getByText(m.download_batch_limit())).toBeTruthy();
});

test("a long directory save keeps the single-task cancel action available",async()=>{
 fixture.snapshot.jobs=[job('1','ready','ready')];let finish!:()=>void;const pending=new Promise<void>(resolve=>{finish=resolve;});
 fixture.store.saveDirectory.mockImplementationOnce(()=>pending);vi.stubGlobal('showDirectoryPicker',vi.fn(async()=>({})));
 render(<MemoryRouter><Downloads/></MemoryRouter>);
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:m.download_save_directory()}));});
 expect(fixture.store.saveDirectory).toHaveBeenCalledOnce();expect(screen.getByText(m.ui_download_saving())).toBeTruthy();
 const cancel=screen.getByRole('button',{name:m.download_cancel()}) as HTMLButtonElement;expect(cancel.disabled).toBe(false);
 await act(async()=>{fireEvent.click(cancel);});expect(fixture.store.cancel).toHaveBeenCalledWith('1');await act(async()=>finish());
});


test("identity changes replace the displayed download totals synchronously",()=>{
 fixture.snapshot.jobs=[job('1','fetching','running'),job('2','ready','ready'),job('3','failed','ready')];
 const view=()=> <MemoryRouter><Downloads/></MemoryRouter>;
 const result=render(view());
 const counts=()=>[...result.container.querySelectorAll('.community-stat-grid dd')].map(node=>node.textContent);
 expect(counts()).toEqual(['1','1','1']);
 fixture.snapshot={scope:null,jobs:[],history:[],persistent:false,busy:false,failure:null};
 result.rerender(view());expect(counts()).toEqual(['0','0','0']);
 fixture.snapshot={...fixture.snapshot,scope:'bob',jobs:[{...job('4','ready','ready'),scope:'bob'}]};
 result.rerender(view());expect(counts()).toEqual(['0','1','0']);
});

test("a single chart starts, pauses, resumes and saves on its detail page", async () => {
  const running = job("1", "fetching", "running");
  const versionId = running.items[0]!.versionId;
  const view = () => <MemoryRouter><ChartDownloadAction publicId="1" versionId={versionId} size={100} title="Example" /></MemoryRouter>;
  const page = render(view());
  const primary = screen.getByRole("button", { name: m.ui_download_chart() });
  const optionsLabel = (format: string) => `${m.ui_download_format()} · ${format}`;
  expect(screen.getByText("100 B")).toBeTruthy();
  const options = screen.getByRole("button", { name: optionsLabel(m.ui_download_format_adx()) });
  expect(options.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(options);
  expect(await screen.findByRole("link", { name: m.public_chart_download() })).toBeTruthy();
  await act(async () => fireEvent.click(primary));
  expect(fixture.store.enqueue).toHaveBeenCalledWith(["1"], "files", { expectedVersion: versionId });
  expect(screen.queryByRole("button", { name: m.download_confirm() })).toBeNull();

  fixture.snapshot.jobs = [running];
  page.rerender(view());
  const progress = screen.getByRole("progressbar", { name: m.download_progress() });
  expect(progress.getAttribute("aria-valuenow")).toBe("25");
  expect(progress.getAttribute("aria-valuemax")).toBe("100");
  expect(screen.getByRole("button", { name: m.download_pause() })).toBe(primary);
  fireEvent.click(primary);
  expect(fixture.store.pause).toHaveBeenCalledWith("1");

  fixture.snapshot.jobs = [job("1", "paused", "paused")];
  page.rerender(view());
  expect(screen.getByRole("button", { name: m.download_resume() })).toBe(primary);
  fireEvent.click(primary);
  expect(fixture.store.resume).toHaveBeenCalledWith("1");

  fixture.snapshot.jobs = [job("1", "ready", "ready")];
  fixture.snapshot.busy = true;
  page.rerender(view());
  const saveOptions = screen.getByRole("button", { name: optionsLabel(m.ui_download_format_adx()) });
  expect(saveOptions.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(saveOptions);
  const format = await screen.findByRole("combobox", { name: m.ui_download_format() }) as HTMLSelectElement;
  expect(format.value).toBe("adx");
  fireEvent.change(format, { target: { value: "zip" } });
  expect(screen.getByRole("button", { name: optionsLabel(m.ui_download_format_zip()) })).toBe(saveOptions);
  expect(screen.getByRole("button", { name: m.download_save_original() })).toBe(primary);
  expect((primary as HTMLButtonElement).disabled).toBe(true);
  fixture.snapshot.busy = false;
  page.rerender(view());
  expect(screen.queryByRole("link", { name: m.public_chart_download() })).toBeNull();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: m.download_save_original() })));
  expect(fixture.store.saveItem).toHaveBeenCalledWith("1", "1", { preserveQueue: true, format: "zip", title: "Example" });

  fixture.snapshot.jobs = [];
  page.rerender(view());
  expect(screen.getByText(m.download_save_requested())).toBeTruthy();
  fixture.snapshot.scope = "bob";
  page.rerender(view());
  expect(screen.queryByText(m.download_save_requested())).toBeNull();
});

test("chart details with CAS enabled keep downloads in the browser queue", async () => {
  const versionId = job("1", "queued", "queued").items[0].versionId;
  const view = () => (
    <MemoryRouter><ChartDownloadAction publicId="1" versionId={versionId} size={100} title="Example" directDownload={false} /></MemoryRouter>
  );
  const page = render(view());
  expect(screen.queryByText("100 B")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: `${m.ui_download_format()} · ${m.ui_download_format_adx()}` }));
  expect(await screen.findByRole("combobox", { name: m.ui_download_format() })).toBeTruthy();
  expect(screen.queryByRole("link", { name: m.public_chart_download() })).toBeNull();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: m.ui_download_chart() })));
  expect(fixture.store.enqueue).toHaveBeenCalledWith(["1"], "files", { expectedVersion: versionId });
  const failed = job("1", "failed", "failed");
  const sha256 = "b".repeat(64);
  failed.items[0]!.files = [{ path: "maidata.txt", size: 40, sha256, url: publicB2FileUrl(sha256, "txt") }];
  fixture.snapshot.jobs = [failed];
  page.rerender(view());
  expect(screen.getByText("40 B")).toBeTruthy();
  expect(screen.queryByRole("link", { name: m.public_chart_download() })).toBeNull();
  expect(screen.getByRole("button", { name: m.download_resume() })).toBeTruthy();
});
