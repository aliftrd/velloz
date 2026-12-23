use crate::httpclient::execute_http_request;
use crate::models::{
    BodyConfig, GraphQLField, GraphQLIntrospectionResult, GraphQLTypeInfo, HttpMethod, RequestItem,
};
use crate::vars::VariableContext;
use anyhow::{Context, Result};
use serde::Deserialize;

/// Full GraphQL schema introspection query matching GoPost's Schema Explorer.
pub const INTROSPECTION_QUERY: &str = r#"query IntrospectionQuery {
  __schema {
    queryType { name }
    mutationType { name }
    subscriptionType { name }
    types {
      kind
      name
      description
      fields(includeDeprecated: true) {
        name
        description
        args {
          name
          type { ...TypeRef }
        }
        type { ...TypeRef }
      }
    }
  }
}
fragment TypeRef on __Type {
  kind
  name
  ofType {
    kind
    name
    ofType {
      kind
      name
      ofType {
        kind
        name
      }
    }
  }
}"#;

#[derive(Deserialize)]
struct Envelope {
    data: Option<DataWrapper>,
    errors: Option<Vec<GqlError>>,
}

#[derive(Deserialize)]
struct GqlError {
    message: String,
}

#[derive(Deserialize)]
struct DataWrapper {
    #[serde(rename = "__schema")]
    schema: SchemaDef,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SchemaDef {
    query_type: Option<NamedRef>,
    mutation_type: Option<NamedRef>,
    subscription_type: Option<NamedRef>,
    #[serde(default)]
    types: Vec<RawType>,
}

#[derive(Deserialize)]
struct NamedRef {
    name: String,
}

#[derive(Deserialize)]
struct RawType {
    kind: String,
    name: String,
    description: Option<String>,
    #[serde(default)]
    fields: Option<Vec<RawField>>,
}

#[derive(Deserialize)]
struct RawField {
    name: String,
    description: Option<String>,
    #[serde(default)]
    args: Vec<RawArg>,
    #[serde(rename = "type")]
    field_type: Option<TypeRef>,
}

#[derive(Deserialize)]
struct RawArg {
    name: String,
    #[serde(rename = "type")]
    arg_type: Option<TypeRef>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TypeRef {
    kind: String,
    name: Option<String>,
    of_type: Option<Box<TypeRef>>,
}

fn format_gql_type(t: Option<&TypeRef>) -> String {
    let Some(t) = t else {
        return "Unknown".to_string();
    };
    match t.kind.as_str() {
        "NON_NULL" => format!("{}!", format_gql_type(t.of_type.as_deref())),
        "LIST" => format!("[{}]", format_gql_type(t.of_type.as_deref())),
        _ => t
            .name
            .clone()
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| format_gql_type(t.of_type.as_deref())),
    }
}

/// Executes a GraphQL introspection query against the request's endpoint and parses Queries, Mutations, Subscriptions, and Types.
pub async fn introspect_schema(
    mut req: RequestItem,
    ctx: &VariableContext,
) -> Result<GraphQLIntrospectionResult> {
    req.method = HttpMethod::Post;
    req.body = BodyConfig::Graphql {
        query: INTROSPECTION_QUERY.to_string(),
        variables: "{}".to_string(),
        operation_name: Some("IntrospectionQuery".to_string()),
    };

    let resp = execute_http_request(&req, ctx).await?;
    if resp.status >= 400 {
        anyhow::bail!("introspection returned HTTP {}: {}", resp.status, resp.body);
    }

    let env: Envelope =
        serde_json::from_str(&resp.body).context("failed to parse GraphQL introspection JSON")?;
    let Some(data) = env.data else {
        let msg = env
            .errors
            .and_then(|e| e.into_iter().next().map(|x| x.message))
            .unwrap_or_else(|| "no schema data returned".to_string());
        anyhow::bail!("GraphQL error: {msg}");
    };

    let query_name = data.schema.query_type.map(|r| r.name).unwrap_or_default();
    let mutation_name = data.schema.mutation_type.map(|r| r.name).unwrap_or_default();
    let sub_name = data
        .schema
        .subscription_type
        .map(|r| r.name)
        .unwrap_or_default();

    let mut out = GraphQLIntrospectionResult::default();
    for t in data.schema.types {
        if t.name.starts_with("__") {
            continue;
        }
        let fields: Vec<GraphQLField> = t
            .fields
            .unwrap_or_default()
            .into_iter()
            .map(|f| GraphQLField {
                name: f.name,
                description: f.description,
                field_type: format_gql_type(f.field_type.as_ref()),
                args: f
                    .args
                    .into_iter()
                    .map(|a| format!("{}: {}", a.name, format_gql_type(a.arg_type.as_ref())))
                    .collect(),
            })
            .collect();

        if t.name == query_name {
            out.queries = fields;
        } else if t.name == mutation_name {
            out.mutations = fields;
        } else if t.name == sub_name {
            out.subscriptions = fields;
        } else if matches!(
            t.kind.as_str(),
            "OBJECT" | "INPUT_OBJECT" | "ENUM" | "INTERFACE"
        ) {
            out.types.push(GraphQLTypeInfo {
                kind: t.kind,
                name: t.name,
                description: t.description,
                fields,
            });
        }
    }

    Ok(out)
}
