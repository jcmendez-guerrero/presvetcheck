// Siweb360 simulado (solo lectura) para el e2e de modo formación: Siweb360 no tiene entorno de pruebas.
// Responde con las muestras de fixtures/siweb; el único cambio es stock 0 y una venta de 1 unidad.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const fixture = (n) =>
  JSON.parse(readFileSync(new URL(`../../../fixtures/siweb/${n}.json`, import.meta.url), 'utf8'));

const sinStock = { total_on_hand: 0, total_available: 0 };
const variante = fixture('farmacia-variant-9001');
Object.assign(variante.data, sinStock, { stock_levels: [] });
const venta = fixture('doc-movements').data[0];

const rutas = {
  'inventory/warehouses': () => fixture('farmacia-warehouses'),
  'inventory/variants': () => fixture('farmacia-variants-cn570016'),
  'inventory/products': () => fixture('doc-products'),
  'inventory/variants/9001': () => variante,
  'inventory/variants/9001/stock': () => ({
    success: true,
    data: { variant_id: 9001, ...sinStock, levels: [] },
  }),
  'inventory/variants/9001/lots': () => ({ success: true, data: [] }),
  'inventory/movements': (q) => ({
    success: true,
    data:
      q.get('variant_id') === '9001'
        ? [{ ...venta, variant_id: 9001, quantity: -1, reason: 'sale_shipment' }]
        : [],
  }),
  tickets: () => fixture('doc-tickets'),
  'tickets/7001': () => fixture('doc-ticket-7001'),
  'tickets/7002': () => fixture('doc-ticket-7002'),
  contacts: () => fixture('doc-contacts-proveedores'),
};

createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const ruta = req.method === 'GET' ? rutas[url.pathname.replace('/api/public/', '')] : undefined;
  res.writeHead(ruta ? 200 : 404, { 'content-type': 'application/json' });
  res.end(JSON.stringify(ruta ? ruta(url.searchParams) : { success: false }));
}).listen(3199);
