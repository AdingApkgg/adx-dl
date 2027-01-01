"""只读检查线上采集入口，不写入测试访问。依赖 Python 3 和 curl。"""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from http.client import parse_headers
from io import BytesIO
from subprocess import run
from urllib.parse import urlsplit


PUBLIC = "https://umami.saop.cc"
LOCALES = ("zh", "zht", "en", "ja", "ko", "id", "ms", "vi", "fil")
SEND_HEADERS = {"content-type", "x-umami-cache", "x-umami-website-id", "x-umami-hostname"}


def request(url, *args):
    # 不跟随登录重定向，不显示 Cloudflare Access 登录地址里的参数。
    result = run(
        ["curl", "-q", "--silent", "--show-error", "--max-time", "12",
         "--connect-timeout", "6", "--compressed", "--suppress-connect-headers",
         "--proto", "=https", "-D", "-", *args, url],
        capture_output=True, timeout=15, check=True,
    )
    response = BytesIO(result.stdout)
    while True:
        status_line = response.readline().split()
        if len(status_line) < 2 or not status_line[0].startswith(b"HTTP/"):
            raise ValueError(f"{url} 没有可读的 HTTP 状态")
        status = int(status_line[1])
        headers = parse_headers(response)
        if status >= 200:
            return status, headers, response.read()


def check_source(locale):
    suffix = "" if locale == "zh" else f"-{locale}"
    origin = f"https://adxdls{suffix}.saop.cc"
    status, headers, _ = request(
        PUBLIC + "/api/send", "-X", "OPTIONS",
        "-H", f"Origin: {origin}",
        "-H", "Access-Control-Request-Method: POST",
        "-H", "Access-Control-Request-Headers: " + ", ".join(sorted(SEND_HEADERS)),
    )
    allowed = {x.strip().lower() for x in headers.get("Access-Control-Allow-Headers", "").split(",")}
    methods = {x.strip() for x in headers.get("Access-Control-Allow-Methods", "").split(",")}
    if (status != 204 or headers.get_all("Access-Control-Allow-Origin") != [origin]
            or "POST" not in methods or not SEND_HEADERS <= allowed):
        raise ValueError(f"{origin} 跨域预检异常，HTTP {status}")
    return origin


def tracker(url):
    status, headers, body = request(url)
    if status != 200 or "javascript" not in headers.get_content_type() or b"umami" not in body:
        raise ValueError(f"{url} 脚本异常，HTTP {status}")
    return sha256(body).hexdigest()


def main():
    status, headers, _ = request(PUBLIC + "/")
    if status != 302 or headers.get("Location") != "https://adxc-umami.saop.cc/":
        raise ValueError("管理入口跳转异常")
    for host in ("adxc-umami.saop.cc", "wg-umami.saop.cc"):
        status, headers, _ = request(f"https://{host}/")
        redirect = urlsplit(headers.get("Location", ""))
        if (status != 302 or redirect.scheme != "https" or
                not (redirect.hostname or "").endswith(".cloudflareaccess.com")):
            raise ValueError(f"{host} 未跳转至 Access，HTTP {status}")
    if request(PUBLIC + "/api/users")[0] != 404:
        raise ValueError("公网采集入口没有拒绝管理路径")
    print("管理入口和公开路径正常")
    with ThreadPoolExecutor(max_workers=3) as pool:
        for origin in pool.map(check_source, LOCALES):
            print("预检通过", origin)
        urls = (PUBLIC + "/script.js", "https://adxc.saop.cc/_s/script.js", "https://wg.saop.cc/_s/script.js")
        hashes = list(pool.map(tracker, urls))
        for url, digest in zip(urls, hashes):
            print(url, digest)
        if len(set(hashes)) != 1:
            raise ValueError("脚本不一致，请核对源站和脚本缓存")


if __name__ == "__main__":
    main()
