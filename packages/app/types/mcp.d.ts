/**
 * @coherent.js/app/mcp: an MCP server that exposes an app's manifest, the
 * manifest and view schemas, manifest validation, an untrusted view preview
 * and page fetches to AI coding agents.
 */

import type { App } from './index.js';

export interface McpServerOptions {
  /** serverInfo name, default 'coherent-app'. */
  name?: string;
  /** serverInfo version, default '0.0.0'. */
  version?: string;
  /** Origin of the requests fetch_page sends, default http://localhost. */
  origin?: string;
  /** Let fetch_page send POST requests, which run actions (default false). */
  allowActions?: boolean;
}

export interface McpTool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: Record<string, boolean>;
}

export interface McpServer {
  /** Answer one parsed JSON-RPC message; null for a notification. */
  handle(message: unknown): Promise<Record<string, unknown> | null>;
  readonly tools: McpTool[];
  /** The revision an initialize settled on, if a legacy client connected. */
  readonly legacyVersion: string | null;
}

/** Protocol revisions served statelessly (per-request _meta). */
export const MODERN_VERSIONS: readonly string[];
/** Revisions served after an initialize handshake. */
export const LEGACY_VERSIONS: readonly string[];

export function createMcpServer(
  app: Pick<App, 'fetch' | 'manifest'>,
  options?: McpServerOptions
): McpServer;

/** Serve over stdio (or the given streams) until the input ends. */
export function serveMcp(
  app: Pick<App, 'fetch' | 'manifest'>,
  options?: McpServerOptions & {
    input?: NodeJS.ReadableStream;
    output?: NodeJS.WritableStream;
  }
): Promise<void>;

/** The single-tag-key rule of view trees, with paths of the offending nodes. */
export function checkTree(tree: unknown): Array<{ path: string; message: string }>;
