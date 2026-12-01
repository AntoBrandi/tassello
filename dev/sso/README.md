# Trying company sign-in

Real identity providers on this machine, to try Tassello's LDAP, Active Directory and OpenID Connect
sign-in against (see [docs/sign-in.md](../../docs/sign-in.md#company-accounts)), with Tassello
itself on ROS 2 Humble in a container. For development only: every password here is fixed and
public, and everything listens on 127.0.0.1 only.

```bash
dev/sso/setup.sh            # needs Docker (DOCKER="sudo docker" without the docker group)
node dev/sso/try.mjs        # signs in as each test account, prints PASS/FAIL per check
npm install --prefix dev/sso/run/browser playwright-core
node dev/sso/browser.mjs    # Keycloak's sign-in and sign-out in headless Chromium, the page running
```

Then open http://localhost:8080 and sign in with any account below.

| Provider | Id in `providers.json` | Where | Test accounts (password) |
|---|---|---|---|
| Local | `local` | | `admin` (`Local-sign-in-pass-1`) |
| OpenLDAP, `uid` bound directly | `ldap` | `ldaps://ldap:1636` | `lea` admin (`lea-password-1`), `olaf` operator (`olaf-password-1`), `nils` in no group (`nils-password-1`) |
| Samba Active Directory, through a service account | `corp` | `ldaps://dc1.corp.example:2636` | `ada` admin (`Ada-password-1`), `bob` operator through the nested group *Field Team* (`Bob-password-1`), `cid` in no group (`Cid-password-1`), `dan` disabled (`Dan-password-1`) |
| The same AD, bound as `{username}@corp.example` | `corp-direct` | | as `corp`; a user who signed in with `corp` is refused here (one provider per username) |
| Keycloak, OpenID Connect | `keycloak` | http://localhost:8180/realms/robots (admin console: `admin` / `admin`) | `kate` admin (`kate-password-1`), `otto` operator (`otto-password-1`), `nora` in no group (`nora-password-1`), `dina` disabled (`dina-password-1`) |

The robot's providers are `providers.json`, copied to `run/auth/` with the users and sessions;
`run/` holds what the setup makes (certificates, the auth folder, panels) and is not committed.
The containers reach the directories by the names their certificates have (`ldap`,
`dc1.corp.example`); open the dashboard as `localhost`, the address Keycloak sends back to.

Change a group in AD to see a role follow it at the next sign-in:

```bash
cd dev/sso
docker compose exec samba samba-tool group removemembers 'Field Team' bob
node try.mjs refused corp bob Bob-password-1 'no group'
docker compose exec samba samba-tool group addmembers 'Field Team' bob
```

`docker compose stop keycloak`, then `docker restart tassello-humble-server`: the sign-in says
Keycloak cannot be reached, and `node try.mjs down` checks it. `docker compose down -v` and
`docker rm -f tassello-humble-server` remove everything.

Entra ID needs a tenant of your own: register a *Web* application with the redirect URI
`http://localhost:8080/api/auth/oidc/entra/callback`, give it a client secret and the app roles
`Robot.Admin` and `Robot.Operator` assigned to test users, and add to `providers.json`:

```json
{"id": "entra", "type": "oidc", "label": "Microsoft",
 "issuer": "https://login.microsoftonline.com/<tenant id>/v2.0",
 "clientId": "<application (client) id>", "clientSecretEnv": "TASSELLO_ENTRA_SECRET",
 "redirectUri": "http://localhost:8080/api/auth/oidc/entra/callback",
 "groupsClaim": "roles", "roles": {"admin": ["Robot.Admin"], "operator": ["Robot.Operator"]}}
```
