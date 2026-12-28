import { analyzeStudio } from "./studio-analysis";

self.onmessage = (event: MessageEvent<string>) => {
  self.postMessage(analyzeStudio(event.data));
};
