import { fileURLToPath } from "node:url";

import { paraglideVitePlugin } from "@inlang/paraglide-js";
import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { reactRouterHonoServer } from "react-router-hono-server/dev";
import { defineConfig } from "vite";

const legacyMotionPackage = /(?:^|[/\\]node_modules[/\\])(?:framer-motion|motion-dom|motion-utils)(?:$|[/\\])/;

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
    // 必须排在 reactRouter() 前面。服务端入口不用默认的 src/client/server.ts，
    // 放在 src/server 里，路径不要加 "./" 前缀（插件按子串匹配它）。
    reactRouterHonoServer({ runtime: "node", serverEntryPoint: "src/server/index.ts" }),
    reactRouter(),
    {
      name: "community-no-legacy-motion",
      apply: "build",
      // 浏览器和 SSR 构建分别调用。检查最终保留的模块和外置 import，忽略构建时已移除的代码。
      generateBundle(_, bundle) {
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== "chunk") continue;
          const bundled = Object.entries(chunk.modules).find(([id, module]) => legacyMotionPackage.test(id) && module.renderedLength > 0)?.[0];
          const external = [...chunk.imports, ...chunk.dynamicImports].find(id => legacyMotionPackage.test(id));
          const forbidden = bundled ?? external;
          if (forbidden) this.error(`Community chunk ${chunk.fileName} contains legacy motion dependency: ${forbidden}`);
        }
      },
    },
  ],
  resolve: {
    // Vite 默认不读 tsconfig 的 paths（Bun 跑测试、worker 时会读）。dash 没配也没事，
    // 是因为它的前端只用 import type 引用 @/，编译时就被擦掉了；这里前后端都有真正的导入。
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    // bun 的隔离安装里 react-router@8.4.0 有两份（按 peer 依赖区分）。开发时
    // react-router-hono-server 如果解析到另一份，React Router 用 instanceof 检查请求
    // 上下文就会失败（报 Invalid `context` value）。强制都从本应用解析，只留一份。
    dedupe: ["react", "react-dom", "react-router"],
  },
  ssr: {
    // 共享界面包只放源码，服务端产物要把它打进去（spec 第 7.1 节）。Vite 只把能从 apps/community 解析到的包
    // （社区站自己声明的依赖）留成 import；工作区链接本来就会被打包，这里写明，不依赖这条默认行为。
    // 留成 import 的包，生产镜像里必须有：镜像只装 dependencies，test/http/build-output.test.ts 检查这一点。
    noExternal: ["@astrodx/ui"],
  },
  server: { port: 5373 },
});
