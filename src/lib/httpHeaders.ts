export type HeaderCategory = "AUTH" | "CONT" | "CACH" | "CLNT" | "CORS" | "API";

export interface HttpHeaderTemplate {
  key: string;
  defaultValue: string;
  category: HeaderCategory;
  description: string;
  suggestions?: string[];
}

export const HTTP_HEADER_TEMPLATES: HttpHeaderTemplate[] = [
  // AUTH
  { key: "Authorization", defaultValue: "Bearer {{token}}", category: "AUTH", description: "Credentials for authenticating the client", suggestions: ["Bearer {{token}}", "Basic {{basicAuth}}"] },
  { key: "X-API-Key", defaultValue: "{{apiKey}}", category: "AUTH", description: "Custom API key authentication header" },
  { key: "Proxy-Authorization", defaultValue: "Basic {{proxyAuth}}", category: "AUTH", description: "Credentials for a proxy server" },
  { key: "Cookie", defaultValue: "session={{sessionId}}", category: "AUTH", description: "Stored HTTP cookies sent by the client" },
  { key: "WWW-Authenticate", defaultValue: "Bearer", category: "AUTH", description: "Authentication scheme definition" },
  // CONT
  { key: "Content-Type", defaultValue: "application/json", category: "CONT", description: "Media type of the request body", suggestions: ["application/json", "application/x-www-form-urlencoded", "multipart/form-data", "text/plain", "application/xml"] },
  { key: "Accept", defaultValue: "application/json", category: "CONT", description: "Acceptable media types for the response", suggestions: ["application/json", "*/*", "text/event-stream", "application/xml"] },
  { key: "Accept-Encoding", defaultValue: "gzip, deflate, br", category: "CONT", description: "Supported content encodings" },
  { key: "Accept-Language", defaultValue: "en-US,en;q=0.9", category: "CONT", description: "Preferred natural languages" },
  { key: "Content-Encoding", defaultValue: "gzip", category: "CONT", description: "Encoding transformations applied to payload" },
  { key: "Content-Disposition", defaultValue: "attachment; filename=\"file.json\"", category: "CONT", description: "Indicates inline or attachment disposition" },
  // CACH
  { key: "Cache-Control", defaultValue: "no-cache", category: "CACH", description: "Caching directives for requests/responses", suggestions: ["no-cache", "no-store", "max-age=3600"] },
  { key: "If-None-Match", defaultValue: "\"etag\"", category: "CACH", description: "Conditional request using ETag" },
  { key: "If-Modified-Since", defaultValue: "Wed, 21 Oct 2026 07:28:00 GMT", category: "CACH", description: "Conditional request based on modification timestamp" },
  { key: "Pragma", defaultValue: "no-cache", category: "CACH", description: "HTTP/1.0 backwards-compatible cache directive" },
  { key: "ETag", defaultValue: "\"v1\"", category: "CACH", description: "Identifier for a specific resource version" },
  // CLNT
  { key: "User-Agent", defaultValue: "Velloz/1.0.0", category: "CLNT", description: "Client application identifier" },
  { key: "Host", defaultValue: "{{host}}", category: "CLNT", description: "Target host and port of the request" },
  { key: "Referer", defaultValue: "https://velloz.dev/", category: "CLNT", description: "Address of the referring page" },
  { key: "Connection", defaultValue: "keep-alive", category: "CLNT", description: "Controls whether network connection stays open" },
  { key: "X-Forwarded-For", defaultValue: "127.0.0.1", category: "CLNT", description: "Originating client IP address through proxies" },
  { key: "X-Forwarded-Proto", defaultValue: "https", category: "CLNT", description: "Original protocol used by the client" },
  // CORS
  { key: "Origin", defaultValue: "http://localhost:3000", category: "CORS", description: "Origin initiating a cross-origin request" },
  { key: "Access-Control-Request-Method", defaultValue: "POST", category: "CORS", description: "HTTP method used in actual CORS request" },
  { key: "Access-Control-Request-Headers", defaultValue: "Content-Type, Authorization", category: "CORS", description: "Headers that will be sent in CORS request" },
  // API
  { key: "X-Request-ID", defaultValue: "{{$uuid}}", category: "API", description: "Correlation ID for tracing a single request" },
  { key: "X-Correlation-ID", defaultValue: "{{$guid}}", category: "API", description: "Distributed tracing correlation identifier" },
  { key: "Idempotency-Key", defaultValue: "{{$uuid}}", category: "API", description: "Ensures safe retries for mutating API calls" },
  { key: "X-RateLimit-Bypass", defaultValue: "false", category: "API", description: "Optional internal rate-limit bypass flag" },
  { key: "X-Client-Version", defaultValue: "1.0.0", category: "API", description: "Semantic version of the calling API client" },
  { key: "Prefer", defaultValue: "return=representation", category: "API", description: "Indicates preferred server behaviors" },
];

export function filterHeaderTemplates(query: string): HttpHeaderTemplate[] {
  const q = query.trim().toLowerCase();
  if (!q) return HTTP_HEADER_TEMPLATES;
  return HTTP_HEADER_TEMPLATES.filter(
    (h) =>
      h.key.toLowerCase().includes(q) ||
      h.category.toLowerCase().includes(q) ||
      h.description.toLowerCase().includes(q),
  );
}
