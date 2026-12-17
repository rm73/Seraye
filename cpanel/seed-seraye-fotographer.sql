-- Opsional: jalankan di phpMyAdmin jika akun demo belum muncul otomatis.
-- Password login: foto-foto

INSERT INTO photographers (id, name, phone, notes, sort_order)
SELECT 'S', 'seraye-fotographer', '08123456789', 'Akun demo fotografer Seraye', 99
WHERE NOT EXISTS (SELECT 1 FROM photographers WHERE id = 'S');

INSERT INTO accounts (id, name, role, phone, password, last_login_at, locked, photographer_id)
SELECT 'acc-seraye-fotographer', 'seraye-fotographer', 'photographer', '08123456789', 'foto-foto', '', 0, 'S'
WHERE NOT EXISTS (
  SELECT 1 FROM accounts WHERE phone IN ('08123456789', '628123456789')
);