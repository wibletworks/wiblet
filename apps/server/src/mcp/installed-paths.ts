import {testStagePaths} from './stage-paths.ts';
// Fixed selectors only. The server decides which operations exist for this connection.
export const installedPaths:Readonly<Record<string,string>>=Object.freeze({
  ...testStagePaths,
  seo_release_audit_v1:'/api/agent/seo/audit',
  core_test_release_commands_v1:'/api/agent/test/release/commands',
  seo_release_pages_v1:'/api/agent/seo/pages',
  seo_release_opportunities_v1:'/api/agent/seo/opportunities',
  seo_metadata_inspect_v1:'/api/agent/seo/metadata/inspect',
  seo_metadata_edit_v1:'/api/agent/seo/metadata/edit',
  core_plugin_inspect_v1:'/api/agent/plugin/inspect',
  core_docs_search_v1:'/api/agent/docs/search',
  core_docs_describe_v1:'/api/agent/docs/describe',
  core_docs_read_v1:'/api/agent/docs/read',
  core_docs_related_v1:'/api/agent/docs/related',
  plugin_forms_export_v1:'/api/agent/forms/export',
  plugin_forms_read_v1:'/api/agent/forms/read',
});
export const listPath='/api/agent/tools';
export function installedSelector(path:string) {
  return path===listPath?'list':Object.keys(installedPaths).find(name=>installedPaths[name]===path);
}
