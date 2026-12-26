import { DatabaseSync } from 'node:sqlite'

// One process, one connection, synchronous read/modify/write before every await.
// Separate databases per QQ app and for demo mode.
export function openStore(file,ledger) {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA secure_delete=ON; '+
    'CREATE TABLE IF NOT EXISTS kv (kind TEXT, k TEXT, v TEXT NOT NULL, PRIMARY KEY(kind,k)) WITHOUT ROWID;')
  // Keep project-wide spending independent of the selected bot and memory restores.
  if(ledger){
    db.prepare('ATTACH DATABASE ? AS billing').run(ledger)
    db.exec('CREATE TABLE IF NOT EXISTS billing.totals (day TEXT PRIMARY KEY,v TEXT NOT NULL) WITHOUT ROWID')
  }
  const get = db.prepare('SELECT v FROM kv WHERE kind=? AND k=?')
  const put = db.prepare('INSERT INTO kv VALUES(?,?,?) ON CONFLICT(kind,k) DO UPDATE SET v=excluded.v')
  const list = db.prepare('SELECT k,v FROM kv WHERE kind=? ORDER BY k DESC')
  const del = db.prepare('DELETE FROM kv WHERE kind=? AND k=?')
  return {
    get:(kind,key) => { const row=ledger&&kind==='usage'?db.prepare('SELECT v FROM billing.totals WHERE day=?').get(key):get.get(kind,key); return row ? JSON.parse(row.v) : undefined },
    put:(kind,key,value) => { if(ledger&&kind==='usage')db.prepare('INSERT OR REPLACE INTO billing.totals VALUES (?,?)').run(key,JSON.stringify(value))
      else put.run(kind,key,JSON.stringify(value)) },
    list:kind => (ledger&&kind==='usage'?db.prepare('SELECT day AS k,v FROM billing.totals ORDER BY day DESC').all():list.all(kind)).map(row=>[row.k,JSON.parse(row.v)]),
    del:(kind,key) => { del.run(kind,key) },
    atomic(fn) {
      db.exec('BEGIN IMMEDIATE')
      try { const v=fn(); db.exec('COMMIT'); return v }
      catch (error) { db.exec('ROLLBACK'); throw error }
    },
    close:()=>db.close()
  }
}
