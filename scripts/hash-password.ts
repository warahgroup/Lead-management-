// Prints a bcrypt hash for a password, in case you need to set one by hand.
// Usage: npm run hash-password -- "the password"
import bcrypt from "bcryptjs";

const pw = process.argv[2];
if (!pw || pw.length < 10) {
  console.error('Usage: npm run hash-password -- "a password of 10+ characters"');
  process.exit(1);
}
console.log(bcrypt.hashSync(pw, 12));
