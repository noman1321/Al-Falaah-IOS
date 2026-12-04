import type { DeviceRegistrationDto } from '../api/dto';
import type { FetchLike } from '../api/http';
import { supabaseRpc, type SupabaseProject } from './rest';

/**
 * Tells the masjid's database whether this installation should receive the
 * masjid's pushes (`register_device` in
 * `database/migrations/0005_devices_and_push.sql`). No worshipper identity is
 * sent: only the random installation id and the registration itself. Nobody
 * can read the stored row back through the Data API.
 */
export async function registerDevice(
  project: SupabaseProject,
  installationId: string,
  registration: DeviceRegistrationDto,
  fetchImpl?: FetchLike,
): Promise<void> {
  await supabaseRpc<unknown>(
    project,
    'register_device',
    { p_installation_id: installationId, p_registration: registration },
    { fetchImpl },
  );
}
