import { agentSeamSuite } from "../testing/seam-suite.ts";
import { fakeAdapter } from "./fake-adapter.ts";

agentSeamSuite("fake adapter", () => fakeAdapter({ chunkDelayMs: 1 }));
