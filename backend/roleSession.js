const { randomBytes, scryptSync, timingSafeEqual } = require("node:crypto");

const DEFAULT_IDLE_MS = 10 * 60_000;
const FIRST_LOCKOUT_MS = 30_000;
const MAX_LOCKOUT_MS = 24 * 60 * 60_000;
const HASH_BYTES = 32;
const PIN_FORMAT = /^\d{6,8}$/;
const { appendAudit } = require("./audit.js");

const LOCKOUT_KEY = "roleLockout";

function validPin(pin) {
  return typeof pin === "string" && PIN_FORMAT.test(pin);
}

function verifyPin(pin, record) {
  if (!record || !validPin(pin)) return false;
  const expected = Buffer.from(record.pinHash, "base64");
  if (expected.length !== HASH_BYTES) return false;
  return timingSafeEqual(scryptSync(pin, Buffer.from(record.salt, "base64"), HASH_BYTES), expected);
}

function createRoleSession({ getDb, now = () => Date.now(), idleMs = DEFAULT_IDLE_MS, onChange = () => {} }) {
  let role = null;
  let trainerId = null;
  let lastActivity = 0;
  let idleTimer;

  const user = (requestedRole) => getDb().prepare("SELECT pinHash, salt FROM app_users WHERE role = ?").get(requestedRole);

  function storePin(requestedRole, pin) {
    const salt = randomBytes(16);
    const pinHash = scryptSync(pin, salt, HASH_BYTES).toString("base64");
    getDb().prepare(`INSERT INTO app_users (role, pinHash, salt, updatedAt) VALUES (?, ?, ?, ?)
      ON CONFLICT(role) DO UPDATE SET pinHash = excluded.pinHash, salt = excluded.salt, updatedAt = excluded.updatedAt`)
      .run(requestedRole, pinHash, salt.toString("base64"), new Date(now()).toISOString());
  }

  function lock() {
    clearTimeout(idleTimer);
    if (!role) return;
    role = null;
    trainerId = null;
    onChange(role);
  }

  function getRole() {
    if (role && (now() - lastActivity >= idleMs || trainerId!=null&&!getDb().prepare("SELECT 1 FROM trainer_pins WHERE trainer_id=?").get(trainerId))) lock();
    return role;
  }

  function scheduleIdleCheck() {
    const remaining = idleMs - (now() - lastActivity);
    idleTimer = setTimeout(() => {
      if (getRole()) scheduleIdleCheck();
    }, Math.max(remaining, 1));
    idleTimer?.unref?.();
  }

  function activate(newRole, id=null) {
    clearTimeout(idleTimer);
    role = newRole;
    trainerId = id;
    lastActivity = now();
    scheduleIdleCheck();
    onChange(role);
  }

  function readAttempts() {
    const value = getDb().prepare("SELECT value FROM app_state WHERE key = ?").pluck().get(LOCKOUT_KEY);
    return value ? JSON.parse(value) : { failures: 0, until: 0 };
  }

  function status() {
    return { role: getRole(), needsSetup: !user("owner"), hasStaff: !!user("staff"),
      retryAfterMs: Math.max(0, readAttempts().until - now()), trainers:getDb().prepare("SELECT t.id,t.name FROM trainers t JOIN trainer_pins p ON p.trainer_id=t.id ORDER BY t.name,t.id").all(), trainerId };
  }

  function setupOwner(pin) {
    if (user("owner")) return { success: false, error: "The Owner PIN is already set." };
    if (!validPin(pin)) return { success: false, error: "Enter a PIN of 6 to 8 digits." };
    storePin("owner", pin);
    activate("owner");
    return { success: true };
  }

  function unlock(requestedRole, pin, id=null) {
    const { failures, until } = readAttempts();
    const retryAfterMs = Math.max(0, until - now());
    if (retryAfterMs > 0) return { success: false, error: "Too many attempts. Wait to try again.", retryAfterMs };
    const record=requestedRole==="trainer"&&Number.isSafeInteger(id)?getDb().prepare("SELECT pinHash,salt FROM trainer_pins WHERE trainer_id=?").get(id):["owner","staff"].includes(requestedRole)?user(requestedRole):null;
    if (!verifyPin(pin, record)) {
      const count = failures + 1;
      const wait = count < 5 ? 0 : Math.min(MAX_LOCKOUT_MS, FIRST_LOCKOUT_MS * 2 ** (count - 5));
      getDb().prepare("INSERT OR REPLACE INTO app_state (key, value) VALUES (?, ?)")
        .run(LOCKOUT_KEY, JSON.stringify({ failures: count, until: now() + wait }));
      return { success: false, error: wait ? "Too many attempts. Wait to try again." : "Incorrect PIN.", retryAfterMs: wait };
    }
    getDb().prepare("DELETE FROM app_state WHERE key = ?").run(LOCKOUT_KEY);
    activate(requestedRole==="trainer"?"staff":requestedRole,requestedRole==="trainer"?id:null);
    return { success: true };
  }

  const usedTrainerPin=(pin,except=null)=>getDb().prepare("SELECT trainer_id,pinHash,salt FROM trainer_pins").all().some(r=>r.trainer_id!==except&&verifyPin(pin,r));
  function setStaffPin(pin) {
    if (getRole() !== "owner") return { success: false, error: "Only the Owner can set the Staff PIN." };
    if (!validPin(pin)) return { success: false, error: "Enter a PIN of 6 to 8 digits." };
    if (verifyPin(pin, user("owner")) || usedTrainerPin(pin)) return { success: false, error: "Choose a PIN different from the Owner PIN." };
    storePin("staff", pin);
    return { success: true };
  }

  function setTrainerPin(id,pin) {
    if(getRole()!=="owner"||!Number.isSafeInteger(id)||!getDb().prepare("SELECT 1 FROM trainers WHERE id=?").get(id))return {success:false,error:"Invalid trainer or permission."};
    if(pin===null){getDb().prepare("DELETE FROM trainer_pins WHERE trainer_id=?").run(id);appendAudit(getDb(),{action:"session.trainerPinDisabled",entityType:"trainer",entityId:id,actorRole:"owner"});return {success:true};}
    if(!validPin(pin)||verifyPin(pin,user("owner"))||verifyPin(pin,user("staff"))||usedTrainerPin(pin,id))return {success:false,error:"Choose a distinct 6–8 digit PIN."};
    const salt=randomBytes(16),pinHash=scryptSync(pin,salt,HASH_BYTES).toString("base64");
    getDb().prepare("INSERT INTO trainer_pins VALUES (?,?,?,?) ON CONFLICT(trainer_id) DO UPDATE SET pinHash=excluded.pinHash,salt=excluded.salt,updatedAt=excluded.updatedAt").run(id,pinHash,salt.toString("base64"),new Date(now()).toISOString());
    appendAudit(getDb(),{action:"session.trainerPin",entityType:"trainer",entityId:id,actorRole:"owner"});
    return {success:true};
  }
  function getActor(){
    const active=getRole(),trainer=trainerId==null?null:getDb().prepare("SELECT id,name FROM trainers WHERE id=?").get(trainerId);
    return {role:active,trainerId:trainer?.id??null,trainerName:trainer?.name??null,authenticated:!!trainer};
  }

  function recoverOwnerPin(pin, authorize, method) {
    if (getRole() || !user("owner")) return { success: false, error: "Start recovery from the locked Owner screen." };
    if (!validPin(pin)) return { success: false, error: "Enter a new PIN of 6 to 8 digits." };
    if (verifyPin(pin, user("staff")) || usedTrainerPin(pin)) return { success: false, error: "Choose a PIN different from the Staff PIN." };
    const db = getDb();
    db.transaction(() => {
      authorize(db);
      storePin("owner", pin);
      db.prepare("DELETE FROM app_state WHERE key = ?").run(LOCKOUT_KEY);
      appendAudit(db, { action: "session.recoverOwner", entityType: "app_user", actorRole: "owner", after: { method } });
    })();
    activate("owner");
    return { success: true };
  }

  return { status, getRole, lock, setupOwner, unlock, setStaffPin, setTrainerPin, getActor, recoverOwnerPin, touch() { if (getRole()) lastActivity = now(); } };
}

module.exports = { createRoleSession, DEFAULT_IDLE_MS };
