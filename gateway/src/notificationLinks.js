// Shared by Logs > Notifications (logs-notifications.ejs) and the topbar bell's own popover list
// (partials/notification-center-items.ejs) so the two never drift into two different definitions
// of "what page does this notification actually point at."
function notificationSourceLink(eventType, sourceId, canView, sourceRef) {
  // Ollama model-pull completions (see ollamaPullState.js) are a background, app-wide signal, not
  // tied to any one row — hence no sourceId to key off, unlike every other case below. Still worth
  // a link back to where that model actually gets managed.
  if (eventType === 'ai_ollama_pull' && canView('ai_chat')) return '/admin/ai';
  if (eventType === 'energy_meter_status' && canView('energy')) return '/energy';
  if ((eventType === 'car_reminder' || eventType === 'charging_plan') && canView('charging')) return '/planner';
  if (eventType === 'car_climate' && canView('charging')) return '/agenda';
  if (eventType === 'energy_device' && canView('energy_manager')) return '/energy-manager';
  if (eventType === 'system_check') return sourceRef || '/logs/system';
  if (eventType === 'energy_config' && canView('energy_manager')) return sourceRef || '/energy-manager/modules/heatpump';
  if (!sourceId) return null;
  if ((eventType === 'monitor_threshold' || eventType === 'threshold_ladder') && canView('monitor')) {
    // ?open=settings auto-expands that monitor's own Chart settings drawer (see monitor-detail.ejs)
    // straight to its threshold ladder, rather than just landing on the page.
    return `/monitor/${sourceId}?open=settings`;
  }
  if ((eventType === 'miniserver_status' || eventType === 'firmware_changed') && canView('miniservers')) {
    return `/miniservers?open=${sourceId}`;
  }
  if ((eventType === 'battery_weak' || eventType === 'device_firmware_changed' || eventType === 'device_offline') && canView('hardware')) {
    // source_ref carries the device's stable device_key (migration 015) so the link lands on that
    // one device and highlights it; without it (a summary of several devices from one poll, or an
    // event recorded before 015) fall back to the Miniserver-scoped list.
    const base = `/hardware?miniserver_id=${sourceId}`;
    return sourceRef ? `${base}&device=${encodeURIComponent(sourceRef)}` : base;
  }
  if (eventType === 'vehicle_source_status' && canView('vehicles')) return `/vehicles/${sourceId}`;
  if (eventType === 'knx_gateway_status' && canView('knx')) return `/knx/${sourceId}`;
  return null;
}

module.exports = { notificationSourceLink };
