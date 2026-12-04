/** Plain-language summaries of change-history entries. */

const ENTITY_LABELS: Record<string, string> = {
  prayer_schedule: 'prayer timings',
  prayer_periods: 'prayer periods',
  juma_schedule: 'Juma timing',
  ramadan_schedule: 'Ramadan timetable',
  ramadan_settings: 'Ramadan settings',
  announcement: 'announcement',
  islamic_event: 'Islamic event',
  hijri_settings: 'Hijri adjustment',
  hijri_override: 'Hijri date correction',
  masjid: 'masjid details',
  app_settings: 'app settings',
  admin_user: 'admin account',
};

const ACTION_LABELS: Record<string, string> = {
  create: 'Created',
  update: 'Updated',
  publish: 'Published',
  unpublish: 'Unpublished',
  delete: 'Deleted',
};

/** Entities whose identifier is a date worth showing in the summary. */
const DATED_ENTITIES = new Set(['prayer_schedule', 'prayer_periods', 'juma_schedule', 'hijri_override']);

/** `Published prayer timings (2026-12-04)`. Unknown values are shown as sent. */
export function describeAuditEntry(entry: { action: string; entity_type: string; entity_id: string }): string {
  const action = ACTION_LABELS[entry.action] ?? entry.action;
  const entity = ENTITY_LABELS[entry.entity_type] ?? entry.entity_type.replace(/_/g, ' ');
  const isDated = DATED_ENTITIES.has(entry.entity_type) && /^\d{4}-\d{2}-\d{2}$/.test(entry.entity_id);
  return isDated ? `${action} ${entity} (${entry.entity_id})` : `${action} ${entity}`;
}

/** The recorded values as readable text. The backend has already removed secrets. */
export function formatAuditData(data: unknown): string {
  if (data === null || data === undefined) {
    return 'Nothing';
  }
  if (typeof data === 'string') {
    return data;
  }
  try {
    return JSON.stringify(data, null, 2);
  } catch {
    return 'Could not be displayed';
  }
}
