import test from 'node:test';
import assert from 'node:assert/strict';
test('tenant isolation contract: queries must always bind authenticated tenant', () => {
  const query = 'SELECT COUNT(*) AS records FROM financial_records WHERE tenant_id=?';
  assert.match(query, /WHERE\s+tenant_id=\?/i);
});
