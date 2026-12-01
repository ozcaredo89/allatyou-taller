export function roleFromToken(token: string | null): 'admin' | 'tecnico' | 'compras' {
  try {
    const encoded = token?.split('.')[1];
    if (!encoded) return 'admin';
    const { rol } = JSON.parse(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')));
    return rol === 'tecnico' || rol === 'compras' ? rol : 'admin';
  } catch { return 'admin'; }
}
