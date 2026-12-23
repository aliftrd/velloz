use crate::models::{KeyValue, TestResult};
use crate::vars::VariableContext;
use base64::Engine as _;
use boa_engine::{
    Context, JsArgs, JsNativeError, JsResult, JsValue, NativeFunction, Source, js_string,
    property::Attribute,
};
use hmac::{Hmac, Mac};
use md5::Md5;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ScriptPhase {
    PreRequest,
    Test,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptRequestInfo {
    pub id: String,
    pub name: String,
    pub method: String,
    pub url: String,
    pub headers: HashMap<String, String>,
    pub body: String,
    pub iteration: usize,
}

#[derive(Debug, Clone, Default)]
pub struct ScriptResponseContext<'a> {
    pub status: u16,
    pub status_text: &'a str,
    pub response_time_ms: u64,
    pub size_bytes: usize,
    pub body: &'a str,
    pub headers: &'a [KeyValue],
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptExecutionResult {
    pub tests: Vec<TestResult>,
    pub console_logs: Vec<String>,
    pub env_updates: HashMap<String, Option<String>>,
    pub global_updates: HashMap<String, Option<String>>,
    pub collection_updates: HashMap<String, Option<String>>,
    pub visualizer_html: Option<String>,
}

/// Cryptographic helpers exposed to `vz` / `pm` scripts (`cryptoHelpers`).
pub fn sha256_hex(input: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    hex::encode(hasher.finalize())
}

pub fn md5_hex(input: &str) -> String {
    let mut hasher = Md5::new();
    hasher.update(input.as_bytes());
    hex::encode(hasher.finalize())
}

pub fn hmac_sha256_hex(secret: &str, data: &str) -> String {
    type HmacSha256 = Hmac<Sha256>;
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).expect("HMAC accepts any key");
    mac.update(data.as_bytes());
    hex::encode(mac.finalize().into_bytes())
}

pub fn hmac_sha256_base64(secret: &str, data: &str) -> String {
    type HmacSha256 = Hmac<Sha256>;
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).expect("HMAC accepts any key");
    mac.update(data.as_bytes());
    base64::engine::general_purpose::STANDARD.encode(mac.finalize().into_bytes())
}

/// Executes a Velloz `vz.*` (or Postman-compatible `pm.*`) script snippet with default context.
pub fn run_script(script: &str, phase: ScriptPhase) -> ScriptExecutionResult {
    run_script_full(script, phase, &VariableContext::default(), None, None)
}

/// Convenience wrapper matching existing call sites.
pub fn run_script_with_context(
    script: &str,
    phase: ScriptPhase,
    response: Option<&ScriptResponseContext<'_>>,
) -> ScriptExecutionResult {
    run_script_full(script, phase, &VariableContext::default(), None, response)
}

const VZ_HARNESS_JS: &str = r#"
(function(init) {
  const __logs = [];
  const __tests = [];
  const __envUpdates = {};
  const __globalUpdates = {};
  const __colUpdates = {};
  let __visualizerHtml = null;

  const envStore = Object.assign({}, init.environment || {});
  const globalStore = Object.assign({}, init.globals || {});
  const colStore = Object.assign({}, init.collection || {});
  const iterStore = Object.assign({}, init.iterationData || {});
  const localVars = {};

  function makeScope(store, updates) {
    return {
      get(key) { return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : undefined; },
      set(key, value) {
        const str = value === undefined || value === null ? "" : String(value);
        store[key] = str;
        if (updates) updates[key] = str;
      },
      unset(key) {
        delete store[key];
        if (updates) updates[key] = null;
      },
      has(key) { return Object.prototype.hasOwnProperty.call(store, key); },
      toObject() { return Object.assign({}, store); }
    };
  }

  function resolveVar(key) {
    if (Object.prototype.hasOwnProperty.call(localVars, key)) return localVars[key];
    if (Object.prototype.hasOwnProperty.call(iterStore, key)) return iterStore[key];
    if (Object.prototype.hasOwnProperty.call(envStore, key)) return envStore[key];
    if (Object.prototype.hasOwnProperty.call(colStore, key)) return colStore[key];
    if (Object.prototype.hasOwnProperty.call(globalStore, key)) return globalStore[key];
    return undefined;
  }

  function stringifyArg(a) {
    if (typeof a === "string") return a;
    try { return JSON.stringify(a); } catch (_) { return String(a); }
  }

  globalThis.console = {
    log: (...args) => __logs.push(args.map(stringifyArg).join(" ")),
    info: (...args) => __logs.push(args.map(stringifyArg).join(" ")),
    warn: (...args) => __logs.push("[warn] " + args.map(stringifyArg).join(" ")),
    error: (...args) => __logs.push("[error] " + args.map(stringifyArg).join(" ")),
  };

  function deepEqual(a, b) {
    if (a === b) return true;
    if (a && b && typeof a === "object" && typeof b === "object") {
      return JSON.stringify(a) === JSON.stringify(b);
    }
    return false;
  }

  function createExpect(actual, negated) {
    function assertCond(ok, msg) {
      const pass = negated ? !ok : ok;
      if (!pass) throw new Error(negated ? "Not expected: " + msg : msg);
    }
    const api = {
      get to() { return api; },
      get be() { return api; },
      get been() { return api; },
      get is() { return api; },
      get that() { return api; },
      get which() { return api; },
      get and() { return api; },
      get has() { return api; },
      get have() { return api; },
      get with() { return api; },
      get at() { return api; },
      get of() { return api; },
      get same() { return api; },
      get not() { return createExpect(actual, !negated); },
      get true() { assertCond(actual === true, `Expected ${JSON.stringify(actual)} to be true`); return api; },
      get false() { assertCond(actual === false, `Expected ${JSON.stringify(actual)} to be false`); return api; },
      get ok() { assertCond(Boolean(actual), `Expected ${JSON.stringify(actual)} to be truthy`); return api; },
      get null() { assertCond(actual === null, `Expected ${JSON.stringify(actual)} to be null`); return api; },
      get undefined() { assertCond(actual === undefined, `Expected ${JSON.stringify(actual)} to be undefined`); return api; },
      get empty() {
        const len = actual == null ? 0 : (actual.length !== undefined ? actual.length : Object.keys(actual).length);
        assertCond(len === 0, `Expected ${JSON.stringify(actual)} to be empty`);
        return api;
      },
      eql(expected) {
        assertCond(deepEqual(actual, expected), `Expected ${JSON.stringify(actual)} to equal ${JSON.stringify(expected)}`);
        return api;
      },
      equal(expected) {
        assertCond(actual === expected, `Expected ${JSON.stringify(actual)} to strictly equal ${JSON.stringify(expected)}`);
        return api;
      },
      below(n) {
        assertCond(typeof actual === "number" && actual < n, `Expected ${actual} to be below ${n}`);
        return api;
      },
      above(n) {
        assertCond(typeof actual === "number" && actual > n, `Expected ${actual} to be above ${n}`);
        return api;
      },
      least(n) {
        assertCond(typeof actual === "number" && actual >= n, `Expected ${actual} to be at least ${n}`);
        return api;
      },
      most(n) {
        assertCond(typeof actual === "number" && actual <= n, `Expected ${actual} to be at most ${n}`);
        return api;
      },
      include(sub) {
        const ok = typeof actual === "string" ? actual.includes(String(sub))
          : Array.isArray(actual) ? actual.includes(sub)
          : (actual && typeof actual === "object" && Object.prototype.hasOwnProperty.call(actual, sub));
        assertCond(ok, `Expected ${JSON.stringify(actual)} to include ${JSON.stringify(sub)}`);
        return api;
      },
      a(typeName) {
        const t = String(typeName).toLowerCase();
        const ok = t === "array" ? Array.isArray(actual)
          : t === "null" ? actual === null
          : t === "object" ? (actual !== null && typeof actual === "object" && !Array.isArray(actual))
          : typeof actual === t;
        assertCond(ok, `Expected ${JSON.stringify(actual)} to be a(n) ${typeName}`);
        return api;
      },
      an(typeName) { return api.a(typeName); },
      property(prop, val) {
        const has = actual !== null && actual !== undefined && Object.prototype.hasOwnProperty.call(actual, prop);
        assertCond(has, `Expected object to have property '${prop}'`);
        if (arguments.length > 1) {
          assertCond(deepEqual(actual[prop], val), `Expected property '${prop}' to equal ${JSON.stringify(val)}`);
        }
        return api;
      },
      lengthOf(n) {
        const len = actual && actual.length !== undefined ? actual.length : -1;
        assertCond(len === n, `Expected length ${len} to equal ${n}`);
        return api;
      },
      oneOf(list) {
        assertCond(Array.isArray(list) && list.includes(actual), `Expected ${JSON.stringify(actual)} to be one of ${JSON.stringify(list)}`);
        return api;
      },
      match(re) {
        assertCond(typeof actual === "string" && re.test(actual), `Expected ${JSON.stringify(actual)} to match ${re}`);
        return api;
      }
    };
    return api;
  }

  const respHeadersMap = {};
  for (const h of (init.responseHeaders || [])) {
    respHeadersMap[String(h.key || "").toLowerCase()] = String(h.value || "");
  }

  const responseObj = init.hasResponse ? {
    code: init.responseStatus,
    status: init.responseStatusText,
    responseTime: init.responseTimeMs,
    responseSize: init.responseSize,
    text() { return init.responseBody; },
    json() { return JSON.parse(init.responseBody); },
    headers: {
      get(k) { return respHeadersMap[String(k || "").toLowerCase()]; },
      has(k) { return Object.prototype.hasOwnProperty.call(respHeadersMap, String(k || "").toLowerCase()); },
      toObject() { return Object.assign({}, respHeadersMap); },
    },
    to: {
      have: {
        status(expected) {
          if (init.responseStatus !== expected) {
            throw new Error(`Expected status ${expected} but got ${init.responseStatus}`);
          }
        },
        header(key) {
          const k = String(key || "").toLowerCase();
          if (!Object.prototype.hasOwnProperty.call(respHeadersMap, k)) {
            throw new Error(`Expected response header '${key}'`);
          }
        }
      }
    }
  } : undefined;

  const vz = {
    environment: makeScope(envStore, __envUpdates),
    globals: makeScope(globalStore, __globalUpdates),
    collectionVariables: makeScope(colStore, __colUpdates),
    iterationData: makeScope(iterStore, null),
    variables: {
      get: resolveVar,
      set(key, val) { localVars[key] = val === undefined || val === null ? "" : String(val); },
      has(key) { return resolveVar(key) !== undefined; },
      replaceIn(str) {
        return String(str).replace(/\{\{\s*([^{}\s]+)\s*\}\}/g, (m, k) => {
          const v = resolveVar(k);
          return v !== undefined ? String(v) : m;
        });
      },
    },
    request: init.request || {},
    response: responseObj,
    info: {
      eventName: init.eventName,
      iteration: init.iteration || 0,
      requestName: (init.request && init.request.name) || "",
      requestId: (init.request && init.request.id) || "",
    },
    test(name, fn) {
      try {
        fn();
        __tests.push({ name: String(name), passed: true, error: null });
      } catch (err) {
        __tests.push({ name: String(name), passed: false, error: err && err.message ? String(err.message) : String(err) });
      }
    },
    expect(actual) { return createExpect(actual, false); },
    visualizer: {
      set(template, data) {
        const jsonData = JSON.stringify(data === undefined ? null : data).replace(/</g, "\\u003c");
        __visualizerHtml = `<script>window.__VELLOZ_DATA__=${jsonData};</script>${String(template)}`;
      }
    }
  };

  globalThis.vz = vz;
  globalThis.pm = vz;
  globalThis.__vellozCollectResult = function() {
    return JSON.stringify({
      tests: __tests,
      consoleLogs: __logs,
      envUpdates: __envUpdates,
      globalUpdates: __globalUpdates,
      collectionUpdates: __colUpdates,
      visualizerHtml: __visualizerHtml,
    });
  };
})
"#;

/// Executes a pre-request or post-response JavaScript script inside an embedded `boa_engine`
/// sandbox with `vz.*` (primary) and `pm.*` (Postman-compatible alias), `console.*`,
/// `btoa`/`atob`, and `cryptoHelpers` (`sha256`, `md5`, `hmacSha256`, `hmacSha256Base64`).
pub fn run_script_full(
    script: &str,
    phase: ScriptPhase,
    var_ctx: &VariableContext,
    request_info: Option<&ScriptRequestInfo>,
    response: Option<&ScriptResponseContext<'_>>,
) -> ScriptExecutionResult {
    let mut result = ScriptExecutionResult::default();
    if script.trim().is_empty() {
        return result;
    }

    let mut ctx = Context::default();

    // Register btoa / atob
    let btoa_fn = NativeFunction::from_fn_ptr(|_, args, context| -> JsResult<JsValue> {
        let input = args.get_or_undefined(0).to_string(context)?.to_std_string_escaped();
        let encoded = base64::engine::general_purpose::STANDARD.encode(input.as_bytes());
        Ok(JsValue::from(js_string!(encoded)))
    });
    let atob_fn = NativeFunction::from_fn_ptr(|_, args, context| -> JsResult<JsValue> {
        let input = args.get_or_undefined(0).to_string(context)?.to_std_string_escaped();
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(input.trim())
            .map_err(|e| JsNativeError::error().with_message(format!("atob error: {e}")))?;
        let decoded = String::from_utf8_lossy(&bytes).into_owned();
        Ok(JsValue::from(js_string!(decoded)))
    });
    let _ = ctx.register_global_builtin_callable(js_string!("btoa"), 1, btoa_fn);
    let _ = ctx.register_global_builtin_callable(js_string!("atob"), 1, atob_fn);

    // Register cryptoHelpers object
    let sha_fn = NativeFunction::from_fn_ptr(|_, args, context| -> JsResult<JsValue> {
        let input = args.get_or_undefined(0).to_string(context)?.to_std_string_escaped();
        Ok(JsValue::from(js_string!(sha256_hex(&input))))
    });
    let md5_fn = NativeFunction::from_fn_ptr(|_, args, context| -> JsResult<JsValue> {
        let input = args.get_or_undefined(0).to_string(context)?.to_std_string_escaped();
        Ok(JsValue::from(js_string!(md5_hex(&input))))
    });
    let hmac_hex_fn = NativeFunction::from_fn_ptr(|_, args, context| -> JsResult<JsValue> {
        let secret = args.get_or_undefined(0).to_string(context)?.to_std_string_escaped();
        let data = args.get_or_undefined(1).to_string(context)?.to_std_string_escaped();
        Ok(JsValue::from(js_string!(hmac_sha256_hex(&secret, &data))))
    });
    let hmac_b64_fn = NativeFunction::from_fn_ptr(|_, args, context| -> JsResult<JsValue> {
        let secret = args.get_or_undefined(0).to_string(context)?.to_std_string_escaped();
        let data = args.get_or_undefined(1).to_string(context)?.to_std_string_escaped();
        Ok(JsValue::from(js_string!(hmac_sha256_base64(&secret, &data))))
    });
    let crypto_obj = boa_engine::object::ObjectInitializer::new(&mut ctx)
        .function(sha_fn, js_string!("sha256"), 1)
        .function(md5_fn, js_string!("md5"), 1)
        .function(hmac_hex_fn, js_string!("hmacSha256"), 2)
        .function(hmac_b64_fn, js_string!("hmacSha256Base64"), 2)
        .build();
    let _ = ctx.register_global_property(js_string!("cryptoHelpers"), crypto_obj, Attribute::all());

    let init_payload = serde_json::json!({
        "eventName": match phase {
            ScriptPhase::PreRequest => "prerequest",
            ScriptPhase::Test => "test",
        },
        "iteration": request_info.map(|r| r.iteration).unwrap_or(0),
        "environment": var_ctx.environment,
        "globals": var_ctx.globals,
        "collection": var_ctx.collection,
        "iterationData": var_ctx.iteration_data,
        "request": request_info,
        "hasResponse": response.is_some(),
        "responseStatus": response.map(|r| r.status).unwrap_or(0),
        "responseStatusText": response.map(|r| r.status_text).unwrap_or(""),
        "responseTimeMs": response.map(|r| r.response_time_ms).unwrap_or(0),
        "responseSize": response.map(|r| r.size_bytes).unwrap_or(0),
        "responseBody": response.map(|r| r.body).unwrap_or(""),
        "responseHeaders": response.map(|r| r.headers).unwrap_or(&[]),
    });

    let bootstrap = format!("{VZ_HARNESS_JS}({init_payload});");
    if let Err(err) = ctx.eval(Source::from_bytes(&bootstrap)) {
        result
            .console_logs
            .push(format!("[script runtime error] {err}"));
        return result;
    }

    if let Err(err) = ctx.eval(Source::from_bytes(script)) {
        result.console_logs.push(format!("[script error] {err}"));
        if phase == ScriptPhase::Test {
            result.tests.push(TestResult {
                name: "Script execution error".to_string(),
                passed: false,
                error: Some(err.to_string()),
            });
        }
    }

    if let Ok(val) = ctx.eval(Source::from_bytes("globalThis.__vellozCollectResult()")) {
        if let Ok(raw_json) = val.to_string(&mut ctx) {
            if let Ok(parsed) =
                serde_json::from_str::<ScriptExecutionResult>(&raw_json.to_std_string_escaped())
            {
                let mut merged = parsed;
                merged.console_logs.extend(result.console_logs);
                merged.tests.extend(result.tests);
                return merged;
            }
        }
    }

    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crypto_helpers_compute_expected_digests() {
        assert_eq!(
            sha256_hex("abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(md5_hex("velloz").len(), 32);
        assert_eq!(hmac_sha256_hex("key", "msg").len(), 64);
        assert!(!hmac_sha256_base64("key", "msg").is_empty());
    }

    #[test]
    fn executes_real_js_with_vz_console_btoa_and_crypto() {
        let script = r#"
            const encoded = btoa("hello");
            const digest = cryptoHelpers.sha256("abc");
            vz.environment.set("encoded", encoded);
            vz.environment.set("decoded", atob(encoded));
            vz.globals.set("hash", digest);
            console.log("ready", encoded);
        "#;
        let res = run_script(script, ScriptPhase::PreRequest);
        assert_eq!(res.console_logs, vec!["ready aGVsbG8="]);
        assert_eq!(res.env_updates.get("encoded"), Some(&Some("aGVsbG8=".to_string())));
        assert_eq!(res.env_updates.get("decoded"), Some(&Some("hello".to_string())));
        assert_eq!(
            res.global_updates.get("hash"),
            Some(&Some(
                "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad".to_string()
            ))
        );
    }

    #[test]
    fn evaluates_vz_and_pm_test_assertions_and_visualizer() {
        let script = r#"
            vz.test('Status code is 200', () => {
              vz.expect(vz.response.code).to.eql(200);
              vz.expect(vz.response.responseTime).to.be.below(500);
            });
            pm.test('Postman alias works too', () => {
              const data = pm.response.json();
              pm.expect(data).to.be.an('object');
              pm.expect(data).to.have.property('items');
              pm.expect(data.items).to.have.lengthOf(2);
            });
            vz.visualizer.set('<div>ok</div>', { count: 2 });
        "#;
        let ctx = ScriptResponseContext {
            status: 200,
            status_text: "OK",
            response_time_ms: 140,
            size_bytes: 32,
            body: r#"{"items":[1,2]}"#,
            headers: &[],
        };
        let res = run_script_with_context(script, ScriptPhase::Test, Some(&ctx));
        assert_eq!(res.tests.len(), 2);
        assert!(res.tests.iter().all(|t| t.passed), "{:?}", res.tests);
        assert!(res.visualizer_html.unwrap_or_default().contains("__VELLOZ_DATA__"));
    }
}
