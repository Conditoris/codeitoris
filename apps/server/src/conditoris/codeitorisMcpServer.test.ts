import { describe, expect, it } from "vite-plus/test";

import { agentTools } from "../mcp/resolveAgentTools.ts";
import {
  CODEITORIS_MCP_SERVER,
  codeitorisMcpServer,
  WORKING_DIRECTORY_HEADER,
  withWorkingDirectory,
} from "./codeitorisMcpServer.ts";

const entry = codeitorisMcpServer(new URL("https://backend.example.com/base"), "secret-token");

const tools = agentTools(
  [
    { name: CODEITORIS_MCP_SERVER, transport: entry.transport },
    { name: "other", transport: { type: "http", url: "https://other.example.com", headers: [] } },
  ],
  [],
);

describe("codeitorisMcpServer", () => {
  it("points at the backend's MCP endpoint and keeps the token out of settings.json", () => {
    expect(entry.transport).toEqual({
      type: "http",
      url: "https://backend.example.com/base/mcp",
      headers: [{ name: "Authorization", value: "Bearer secret-token", sensitive: true }],
    });
  });
});

describe("withWorkingDirectory", () => {
  it("adds the folder to the Codeitoris entry only", () => {
    const result = withWorkingDirectory(tools, "D:\\work\\repo");
    const [codeitoris, other] = result.servers;
    expect(codeitoris?.transport.type === "http" && codeitoris.transport.headers).toContainEqual({
      name: WORKING_DIRECTORY_HEADER,
      value: "D:\\work\\repo",
      sensitive: false,
    });
    expect(other).toEqual(tools.servers[1]);
    expect(result.fingerprint).not.toBe(tools.fingerprint);
  });

  it("replaces a header left by an earlier folder", () => {
    const once = withWorkingDirectory(tools, "/home/ada/a");
    const twice = withWorkingDirectory(once, "/home/ada/b");
    const headers =
      twice.servers[0]?.transport.type === "http" ? twice.servers[0].transport.headers : [];
    expect(headers.filter((header) => header.name === WORKING_DIRECTORY_HEADER)).toEqual([
      { name: WORKING_DIRECTORY_HEADER, value: "/home/ada/b", sensitive: false },
    ]);
  });

  it("leaves out a folder a header cannot carry", () => {
    expect(withWorkingDirectory(tools, "/home/zoë/repo")).toBe(tools);
  });

  it("changes nothing without a Codeitoris entry", () => {
    const without = agentTools([tools.servers[1]!], []);
    expect(withWorkingDirectory(without, "/repo")).toBe(without);
  });
});
