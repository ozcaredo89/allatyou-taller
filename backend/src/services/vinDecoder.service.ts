export async function decodeVin(vin: string, request: typeof fetch = fetch) {
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) return {};
  try {
    const response = await request(
      'https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/' + vin + '?format=json',
      { signal: AbortSignal.timeout(2500) }
    );
    if (!response.ok) return {};
    const { Results } = await response.json() as { Results?: Record<string, unknown>[] };
    const match = Results?.[0];
    if (!match) return {};
    function field(key: string) {
      const value = match?.[key];
      return typeof value === 'string' && value.trim() ? value.trim().slice(0, 160) : undefined;
    }
    return { marca: field('Make'), linea: field('Model'), modelo: field('ModelYear'), motor: field('EngineModel') };
  } catch {
    return {};
  }
}
