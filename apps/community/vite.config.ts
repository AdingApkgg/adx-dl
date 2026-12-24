import { fileURLToPath } from "node:url";

import { paraglideVitePlugin } from "@inlang/paraglide-js";
import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, isRunnableDevEnvironment } from "vite";

import { CHAT_LIVE_PATH } from "./src/shared/chat";
import { ROOM_LIVE_PATH } from "./src/shared/room";

const legacyUiPackage = /(?:^|[/\\]node_modules[/\\])(?:@fluentui|@griffel)(?:$|[/\\])/;
const serverEntry = "src/server/index.ts";

export default defineConfig({
  plugins: [
    // CSS 入口是 src/client/app.css，类名从哪里找也写在那里。
    tailwindcss(),
    // 选项必须和 package.json 里 i18n 脚本的参数一致：两边编译进同一个目录，
    // 哪一边少了 emitTsDeclarations，编译时就会把 .d.ts 删掉。
    // 地址只认 url（认不出就是基础语言 zh），不看 Cookie 和浏览器语言（spec 第 11.1 节）。
    paraglideVitePlugin({
      project: "./project.inlang",
      outdir: "./src/paraglide",
      strategy: ["url", "baseLocale"],
      // 插件默认在开发时按语言分文件、构建时按文案分文件；固定成一种，免得开发服务器
      // 和 i18n 脚本来回改写同一个目录。
      outputStructure: "message-modules",
      emitTsDeclarations: true,
    }),
    {
      name: "community-dev-server",
      apply: "serve",
      configureServer(vite) {
        const ssr = vite.environments.ssr;
        if (!isRunnableDevEnvironment(ssr)) throw new Error("Community requires a runnable Vite SSR environment");
        // Redis、存储锁和内部监听只启动一次。路由模块由入口里的 createRequestHandler 按请求加载。
        type Backend = typeof import("./src/server/index");
        let backend: Promise<Backend> | undefined;
        const load = () => backend ??= ssr.runner.import<Backend>(`/${serverEntry}`);
        vite.httpServer?.once("close", () => void backend?.then(server => server.shutdown()));
        vite.httpServer?.on("upgrade", (req, socket, head) => {
          const path = req.url?.split("?")[0];
          if (path !== CHAT_LIVE_PATH && path !== ROOM_LIVE_PATH) return; // 其他升级请求交给 Vite HMR。
          void load().then(({ publicServer }) => publicServer.emit("upgrade", req, socket, head))
            .catch(() => socket.destroy());
        });
        // 在 Vite 静态资源、模块转换之后，reactRouter() 的默认页面处理之前接管请求。
        return () => {
          vite.middlewares.use((req, res, next) => {
            void load().then(({ publicServer }) => publicServer.emit("request", req, res)).catch(next);
          });
        };
      },
    },
    reactRouter(),
    {
      name: "community-no-legacy-ui",
      apply: "build",
      // 浏览器和 SSR 构建分别调用。检查最终保留的模块和外置 import，忽略构建时已移除的代码。
      generateBundle(_, bundle) {
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== "chunk") continue;
          const bundled = Object.entries(chunk.modules).find(([id, module]) => legacyUiPackage.test(id) && module.renderedLength > 0)?.[0];
          const external = [...chunk.imports, ...chunk.dynamicImports].find(id => legacyUiPackage.test(id));
          const forbidden = bundled ?? external;
          if (forbidden) this.error(`Community chunk ${chunk.fileName} contains legacy UI dependency: ${forbidden}`);
        }
      },
    },
  ],
  resolve: {
    // Vite 默认不读 tsconfig 的 paths（Bun 跑测试、worker 时会读）。dash 没配也没事，
    // 是因为它的前端只用 import type 引用 @/，编译时就被擦掉了；这里前后端都有真正的导入。
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    // Bun 按 peer 依赖隔离安装。入口和路由必须共用一份 React Router，否则请求上下文的 instanceof 检查会失败。
    dedupe: ["react", "react-dom", "react-router"],
  },
  environments: {
    ssr: { build: { rolldownOptions: { input: serverEntry } } },
  },
  ssr: {
    // 共享界面包只放源码，服务端产物要把它打进去（spec 第 7.1 节）。Vite 只把能从 apps/community 解析到的包
    // （社区站自己声明的依赖）留成 import；工作区链接本来就会被打包，这里写明，不依赖这条默认行为。
    // 留成 import 的包，生产镜像里必须有：镜像只装 dependencies，test/http/build-output.test.ts 检查这一点。
    noExternal: ["@astrodx/ui"],
  },
  server: { port: 5373 },
});
