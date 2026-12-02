import pg from 'pg';
import { authenticator } from 'otplib';
import { encryptTotpSecret } from './src/totp-secret.mjs';

const email = process.argv[2]?.trim().toLowerCase();
if (!email || !email.includes('@')) throw new Error('Indica el correo de una cuenta existente.');
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
try {
  const { rows: [user] } = await db.query(
    "SELECT id FROM users WHERE email=$1 AND role IN ('RIDER','WORKSHOP_ADMIN') AND totp_secret IS NULL",
    [email],
  );
  if (!user) throw new Error('La cuenta debe existir y no tener MFA configurado.');
  const secret = authenticator.generateSecret();
  const uri = authenticator.keyuri(email, 'MotoSys', secret);
  const { rowCount } = await db.query(
    "UPDATE users SET totp_secret=$2,session_version=session_version+1 WHERE id=$1 AND totp_secret IS NULL AND role IN ('RIDER','WORKSHOP_ADMIN')",
    [user.id, encryptTotpSecret(secret, user.id)],
  );
  if (!rowCount) throw new Error('La cuenta cambió mientras se preparaba la inscripción.');
  process.stdout.write(`ID de la cuenta: ${user.id}\nURI privada para el autenticador: ${uri}\n`);
} finally {
  await db.end();
}
