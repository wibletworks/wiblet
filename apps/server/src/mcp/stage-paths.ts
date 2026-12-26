// Data only. The stdio client must not import server authority or the dispatcher.
export const testStagePaths: Readonly<Record<string,string>> = Object.freeze({
  core_test_release_destinations_v1:'/api/agent/test/release/destinations',
  core_test_release_compare_v1:'/api/agent/test/release/compare',
  core_test_release_history_v1:'/api/agent/test/release/history',
  core_test_release_waiting_v1:'/api/agent/test/release/waiting',
  core_test_release_candidate_v1:'/api/agent/test/release/candidate',
  core_test_release_page_v1:'/api/agent/test/release/page',
  core_test_release_served_page_v1:'/api/agent/test/release/served-page',
  core_test_release_freeze_v1:'/api/agent/test/release/freeze',
  core_test_release_restore_v1:'/api/agent/test/release/restore',
  core_test_release_approve_v1:'/api/agent/test/release/approve',
  core_test_release_activate_v1:'/api/agent/test/release/activate',
  core_test_bridge_health_v1:'/api/agent/test/bridge/health',
  core_test_bridge_recover_v1:'/api/agent/test/bridge/recover',
});
