"""Owner recovery commands. Run inside the Cink container."""
import argparse
import getpass
import sqlite3

from . import auth
from .config import load_config
from .database import connect


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("status")
    reset = commands.add_parser("reset-password")
    reset.add_argument("--username", help="Also change the owner username")
    reset.add_argument("--disable-mfa", action="store_true", help="Remove MFA if the authenticator is lost")
    commands.add_parser("revoke-sessions")
    args = parser.parse_args()
    path, _, _ = load_config()
    if not path.is_file():
        parser.exit(1, "Cink database not found. Start the service first.\n")
    try:
        password = None
        if args.command == "reset-password":
            password = getpass.getpass("New temporary password: ")
            if password != getpass.getpass("Confirm password: "):
                raise ValueError("Passwords do not match.")
        with connect(path) as c:
            c.execute("BEGIN IMMEDIATE")
            owner = c.execute("SELECT * FROM owner WHERE id=1").fetchone()
            if not owner:
                raise ValueError("Owner account not found.")
            if args.command == "status":
                print("Owner:", owner["username"])
                print("MFA:", "enabled" if owner["totp_secret"] else "disabled")
                print("Password change required:", bool(owner["must_change"]))
            elif args.command == "revoke-sessions":
                c.execute("DELETE FROM sessions")
                c.execute("DELETE FROM trusted_devices")
                print("All sessions revoked.")
            else:
                username = args.username or owner["username"]
                auth.validate_identity(username, password)
                c.execute("UPDATE owner SET username=?,password_hash=?,must_change=1 WHERE id=1",
                          (username, auth.password_hash(password)))
                if args.disable_mfa:
                    c.execute("""UPDATE owner SET totp_secret=NULL,totp_step=-1,recovery='[]',
                        pending_secret=NULL,pending_until=NULL WHERE id=1""")
                c.execute("DELETE FROM sessions")
                c.execute("DELETE FROM auth_attempts")
                print("Password reset. Change it after signing in.")
    except (ValueError, OSError, sqlite3.Error) as error:
        parser.exit(1, f"Recovery failed: {error}\n")


if __name__ == "__main__":
    main()
