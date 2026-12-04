# План: интеграция SourceCraft в Desktop Plus (форк GitHub Desktop)

> **Самодостаточный план для агента-исполнителя.** Прежние версии плана и их
> «проверено/не проверено» не нужны — здесь собраны только корректные,
> сверенные с **реальным кодом этого репозитория** и с **живым Swagger**
> SourceCraft факты. Всё, что всё ещё не подтверждено, явно помечено
> **НЕ ПРОВЕРЕНО**; не выдавать за факт. Отчётность честная: что сделано,
> что проверено, что нет.
>
> Репозиторий: `desktop-plus/desktop-plus`, upstream `desktop/desktop`.
> **Уже внутри репозитория, на ветке `main`.** Рабочая папка содержит
> `app/src/...`, `package-lock.json`, `tsconfig.json`, `AGENTS.md`,
> `.github/...`. Клонировать заново **не нужно**. Ветка `feature/sourcecraft`.
> **Инструкции проекта обязательны:** `AGENTS.md`,
> `.github/CONTRIBUTING.md`, `.github/copilot-instructions.md`;
> strict TypeScript; `assertNever` для exhaustiveness; `readonly`;
> интерфейсы с `I`-префиксом; именованные экспорты; **перед подготовкой PR —
> `prepare-team-pr` skill** и `.github/pull_request_template.md`.
> В этом задании **не** создавать PR.

---

## 0. Контекст

Добавить поддержку стороннего git-хостинга **SourceCraft** (Яндекс):

- вход через **персональный токен (PAT)**; **публичного OAuth для сторонних
  приложений у SourceCraft нет**;
- список аккаунтов, список репозиторий, клонирование;
- авторизация git-операций (clone/push/pull) токеном аккаунта;
- **PR / issues / checks / push-protection на первом этапе — заглушки**,
  как предлагается для Forgejo. (Внимание: в **этом** форке реальный
  `ForgejoAPI` **не** является заглушкой — см. §3.2(9). `SourceCraftAPI`
  пишется отдельно, наследуя `API`, с явными заглушками.)

### Три домена — ключевой нюанс всей интеграции

| Назначение | Домен |
|---|---|
| REST API | `https://api.sourcecraft.tech` |
| Git HTTPS | `git.sourcecraft.dev`, remote `https://git@git.sourcecraft.dev/<org_slug>/<repo_slug>.git` |
| Git SSH | `ssh.sourcecraft.dev`, remote `ssh://ssh.sourcecraft.dev[:443]/<org_slug>/<repo_slug>.git` (офиц. без `:443`; **без `git@`**) |
| Веб-интерфейс | `https://sourcecraft.dev` |

`getHTMLURL(SourceCraftAPIEndpoint)` обязан возвращать **git-домен**
`https://git.sourcecraft.dev`, **а не** `sourcecraft.dev`, иначе сопоставление
remote↔аккаунт и trampoline-креды молча сломаются (см. §3.4–3.5).

---

## 1. Откуда брать документацию

1. **Swagger (главный источник).** **В репозитории его нет**
   (`research/sourcecraft.swagger.json` отсутствует). Реальный источник:
   **`https://api.sourcecraft.tech/sourcecraft.swagger.json`**
   (OpenAPI 2.0; ~198 путей; `securityDefinitions` отсутствуют).
   `https://api.sourcecraft.tech/swagger.json` и `.../openapi.json` → **401**.
   Интерактивно: `https://api.sourcecraft.tech/docs/index.html`.
   Читать скачанный файл, а не интернет, при уточнении схем.
   Подтверждённые пути: `GET /user`, `GET /me/repos`, `GET /me/orgs`,
   `GET /repos/{org_slug}/{repo_slug}`,
   `GET /repos/{org_slug}/{repo_slug}/branches`, `GET /repos` (каталог, не нужен).
2. **Документация SourceCraft** (доступна; `.md`-варианты в `alternate`):
   - `https://sourcecraft.dev/portal/docs/ru/sourcecraft/operations/api-start`
     (`.../api-start.md`; REST `https://api.sourcecraft.tech`, PAT
     `Authorization: Bearer <PAT>`, `GET /me/issues`...);
   - `https://sourcecraft.dev/portal/docs/ru/sourcecraft/operations/repo-clone`
     (clone URL, домены `git.sourcecraft.dev`/`ssh.sourcecraft.dev`, PAT);
   - **PAT: `https://sourcecraft.dev/portal/docs/ru/sourcecraft/security/pat`
     и `.../security/pat.md`. Страница существует.** (Утверждение прежнего
     плана про 404 опровергнуто.) Как создать: Домой → **Доступ** →
     **Персональные токены доступа** → **Сгенерировать новый токен** →
     Название, срок, **Доступ к репозиторию** (Все / Только выбранные ≤10),
     **Разрешения** (роли) → **Сгенерировать токен** → **скопировать сразу**
     (повторно не показывается). Удалить — там же.
3. **Код-референс.** `app/src/lib/api.ts`, `class ForgejoAPI` (~4285),
   `class GiteaAPI`, `BitbucketAPI`, `GitLabAPI`, `RegisteredApiType`
   (`app/src/lib/endpoint-api-type-registry.ts`).

Справка по API (подтверждено Swagger + docs):

- Аутентификация: `Authorization: Bearer <PAT>`. Без токена `GET /user` → 401.
- Лимит ~10 rps. Пагинация `page_size`/`page_token` (**не** `per_page`/`page`).
- `schemes: [http, https]`, `application/json`.
- **Git HTTPS-аутентификация:** `username` = **произвольное имя**
  (`https://anyname:<PAT>@git.sourcecraft.dev/...`); `password` = PAT.
  `account.login` подходит, но **не обязателен** (см. §3.5).
  Домен `git.sourcecraft.dev`. Офиц. HTTPS-clone `https://git@git.sourcecraft.dev/...`.
- **Git SSH:** `ssh://ssh.sourcecraft.dev[:443]/<org>/<repo>.git`, **без `git@`**
  (офиц. `ssh://ssh.sourcecraft.dev/...`; план ранее называл `:443`).
  Поддерживать оба варианта.

---

## 2. Схемы SourceCraft (проверено по реальному Swagger)

### `Repository` (ответ `GET /repos/{org_slug}/{repo_slug}`, `GET /me/repos`)

```text
id: string
name: string                 # DEPRECATED, использовать slug
slug: string
default_branch: string
organization: OrganizationEmbedded?   # опционально
template_type, is_empty, description
visibility: 'public' | 'internal' | 'private'   # Repository.Visibility
logo: Image                  # { url: string }
clone_url: CloneURL          # { https: string, ssh: string }
web_url: string              # страница репо в веб-UI — брать как есть, не строить
links: Link[]                # { link, type }
counters: RepositoryCounters
last_updated: string(date-time)?
language, parent (RepositoryEmbedded, только fork), migration_source,
project (ProjectEmbedded?), rating, settings (RepositorySettings)
```

- **НЕТ `has_issues`, НЕТ `archived`.** Синтезировать `has_issues: true`,
  `archived: false`.
- **`OrganizationEmbedded` = `{ id?: string, slug?: string }` ТОЛЬКО.**
  **НЕТ `logo`, `web_url`, `name`, `type`.** Не обращаться к
  `organization.logo.url` / `organization.web_url` / `organization.type`.
- `parent` = `RepositoryEmbedded`, только для fork; `fork = parent != null`.
- `private = visibility !== 'public'` (`internal` → private).
- `name` → `slug`. `clone_url.https`/`clone_url.ssh`. `pushed_at ← last_updated`.

### `OrganizationEmbedded` (дословно)

```json
{ "type": "object", "properties": { "id": {"type":"string"}, "slug": {"type":"string"} } }
```

### `CloneURL` = `{ https: string, ssh: string }`. `Image` = `{ url: string }`.
### `Link` = `{ link, type }`. `Image` для `avatar`/`logo` → брать `.url`.

### `UserProfile` (ответ `GET /user`)

```text
id: string
username: string
display_name: string
bio, location (v1.Location), timezone (Timezone), workplace (Workplace)
links: Link[]
status (ProfileStatus), avatar (Image), background_image (Image),
visibility (ProfileVisibility)
```

- **НЕТ `web_url`, `email`, `type`, `plan`.**
  `html_url: ''`, `email: null`, `type: 'User'`, **без plan**.
- `login = username`, `name = display_name || null`, `avatar_url = avatar?.url ?? ''`.

### `ListMyRepositoriesResponse` = `{ repositories: Repository[], next_page_token?: string }`.
### `ListMyOrganizationsResponse` = `{ organizations: Organization[] }` (без пагинации).
### `Repository.Visibility` = `public|internal|private`. `id` — **строка**.

### Числовой id аккаунта

`Account.id` и `IAPIFullIdentity.id` — **числа**; SourceCraft `id` — строка.
Преобразование: стабильный 32-bit FNV-1a хэш строки.
**`deriveNumericAccountId(login: string): number` находится в
`app/src/lib/derive-numeric-account-id.ts`, НЕ в `api.ts`.** Импорт
`import { deriveNumericAccountId } from './derive-numeric-account-id'`.
Хешировать **`id`, а не `username`**. `login.toLowerCase()` внутри. `|| 1`.

### Внутренние типы Desktop Plus (проверено `app/src/lib/api.ts`)

`IAPIRepository` (213): `clone_url`, `ssh_url`, `html_url`, `name`, `owner:
IAPIIdentity{id,login,avatar_url,html_url,type:'User'|'Organization'}`,
`private: boolean|null`, `fork`, `default_branch`, `pushed_at`, `has_issues`,
`archived`. `IAPIFullRepository` (274) = `+ parent: IAPIRepository|undefined`
+ `permissions?: IAPIRepositoryPermissions{admin,push,pull}`.
`IAPIRepositoryCloneInfo` (263) `{ url, defaultBranch? }`.
**`IAPIFullIdentity` (444) НЕ экспортируется** — `fetchAccount()` реализовывать
возвращением литерала, имя типа не импортировать.
**`IAPIOrganization` = `{id,url,login,avatar_url}`.**
`GitProtocol = 'ssh'|'https'` (`remote-parsing.ts`).
`HttpStatusCode.Unauthorized` импортирован в `api.ts`.

### Маппер `toIAPIRepositoryFromSourceCraft` (итог; поправлен по Swagger)

```ts
function toIAPIRepositoryFromSourceCraft(
  repo: ISourceCraftAPIRepository
): IAPIRepository {
  const orgSlug = repo.organization?.slug ?? ''
  return {
    clone_url: repo.clone_url?.https ?? '',
    ssh_url: repo.clone_url?.ssh ?? '',
    html_url: repo.web_url ?? '',
    name: repo.slug,                         // slug, не deprecated name
    owner: {
      id: deriveNumericAccountId(orgSlug),
      login: orgSlug,
      avatar_url: '',                        // OrganizationEmbedded без лого
      html_url: '',                          // OrganizationEmbedded без web_url
      type: 'User',
    },
    private: repo.visibility === 'public' ? false : true,
    fork: repo.parent != null,
    default_branch: repo.default_branch ?? '',
    pushed_at: repo.last_updated ?? '',
    has_issues: true,                        // в SourceCraft-схеме нет
    archived: false,                         // в SourceCraft-схеме нет
  }
}

function toIAPIFullRepositoryFromSourceCraft(
  repo: ISourceCraftAPIRepository
): IAPIFullRepository {
  return {
    ...toIAPIRepositoryFromSourceCraft(repo),
    parent: undefined,                       // fork-родитель не мапим на этапе-1
    permissions: { admin: true, push: true, pull: true }, // прав нет → assume-can-write
  }
}
```

`ISourceCraftAPIRepository` — минимальный интерфейс по схеме `Repository`,
все поля кроме `id`/`slug` опциональны, `clone_url?`, `organization?`,
`parent?`, `visibility?`, `last_updated?`, `web_url?`, `default_branch?`.

---

## 3. Изменения в коде — по шагам

### 3.1. Модели

1. `app/src/models/account.ts`: `AccountAPIType` += `'sourcecraft'`.
2. `app/src/models/github-repository.ts`: `RepoType` += `'sourcecraft'`.
   `deduceRepositoryType(url)` (97): **не используется в `app/src`, но
   `RepoType` теперь шире; нет `assertNever`.** Добавить
   `host === SourceCraftGitDomain || host === SourceCraftSSHDomain → 'sourcecraft'`.
   (`host` для `ssh:` = `parsed.hostname`.) **НЕ ПРОВЕРЕНО** что нужно в
   проде, но безопасно.
3. `app/src/models/clone-repository-tab.ts`: `enum CloneRepositoryTab` +=
   `SourceCraft` **перед** `Generic`. Числовые значения не персистятся
   (`selectedCloneRepositoryTab` только в памяти `app-store`). Учесть, что
   `Generic` сдвинется; `ALL_CLONE_REPO_TABS`/`NON_GENERIC_CLONE_REPO_TABS`
   вычисляются автоматически.

### 3.2. `app/src/lib/api.ts` — ядро

4. **Константы** рядом с `BitbucketCloudDomain`/`GiteaCloud*` (~3401):

```ts
export const SourceCraftAPIEndpoint = 'https://api.sourcecraft.tech'
export const SourceCraftWebURL = 'https://sourcecraft.dev'
export const SourceCraftGitDomain = 'git.sourcecraft.dev'
export const SourceCraftSSHDomain = 'ssh.sourcecraft.dev'
```

5. **`deriveApiType`** (~3436): вставить **до** `getRegisteredApiType(...)
   ?? defaultValue ?? 'enterprise'`:
   `endpoint === SourceCraftAPIEndpoint → 'sourcecraft'`.

6. **`getEndpointForRepository`** (~3256; `parsed.hostname`, без порта):
   `parsed.hostname === SourceCraftGitDomain → SourceCraftAPIEndpoint`;
   `parsed.hostname === SourceCraftSSHDomain → SourceCraftAPIEndpoint`.

7. **`getThirdPartyCloudAPIEndpointForHost`** (~3351; `host` может содержать
   `:port`, см. `asHost`; SSH-порт `:443` для sourcecraft). Добавить:
   `SourceCraftGitDomain`, `SourceCraftSSHDomain`,
   `'api.sourcecraft.tech'`, `'sourcecraft.dev'` → `SourceCraftAPIEndpoint`.
   **Нормализовать:** сравнивать `host` без порта
   (`host.split(':')[0]`, как `hostnameOf` в `endpoint-api-type-registry.ts`)
   либо добавить `case `${SourceCraftSSHDomain}:443``. (`parseRemote` для ssh
   ставит `port=null`, см. §3.4, но `tryGetHost`-fallback в `getAPIEndpoint`
   может дать `:443`.)
   `RegisteredApiType` **не расширять** `'sourcecraft'`.

8. **`getHTMLURL`** (~3289): `endpoint === SourceCraftAPIEndpoint →
   'https://git.sourcecraft.dev'`. **Не** `SourceCraftWebURL`. Ставить рядом
   с `GiteaCloudAPIEndpoint→GiteaCloudURL`, до `getRegisteredEndpoint`.
   Зачем (проверено по коду): `remoteMatchesEndpoint`
   (`app/src/lib/repository-matching.ts:197`, `new URL(getHTMLURL(endpoint))`
   vs `getRemoteWebHost`), `findGitHubTrampolineAccount`
   (`app/src/lib/trampoline/find-account.ts`, `origin === parsedUrl.origin`),
   `isAccountForRemote` (`origin === origin`), `isSameOrigin`
   (`trampoline-credential-helper.ts:143`), `getFriendlyEndpoint`
   (`app/src/models/account.ts`).
   **Оговорка:** origin-сравнение в `find-account.ts` работает для **HTTPS**
   remote; SSH-remote `ssh://ssh.sourcecraft.dev...` там **не** совпадёт —
   отдельно см. §3.4/§3.5. `web_url` репозитория берётся из API-поля, не
   строится через `getHTMLURL`.

9. **`class SourceCraftAPI extends API`** (образец — `ForgejoAPI`, **но НЕ
   копировать его PR-реализации**; в этом форке `ForgejoAPI` полноценный,
   реализует `fetchAllOpenPullRequests`/`fetchIssues`/`fetchCombinedRefStatus`/
   `createRepository`/`forkRepository`...; `GiteaAPI extends ForgejoAPI`).
   `SourceCraftAPI extends API`, минимальные переопределения + заглушки.

```ts
export class SourceCraftAPI extends API {
  public constructor(
    endpoint: string,
    token: string,
    login: string | UnknownLogin,
    manageAccountToken = true
  ) {
    super(endpoint, token, login, undefined, manageAccountToken)
  }

  // GET /user -> IAPIFullIdentity
  public override async fetchAccount() {
    const response = await this.request(this.endpoint, 'GET', 'user')
    const u = await parsedResponse<ISourceCraftAPIUserProfile>(response)
    return {
      id: deriveNumericAccountId(u.id),     // хеш id-строки, не username
      login: u.username,
      avatar_url: u.avatar?.url ?? '',
      html_url: '',                         // в UserProfile нет web_url
      name: u.display_name || null,
      email: null,
      type: 'User' as const,                // без plan
    }
  }

  public override async fetchEmails(): Promise<ReadonlyArray<IAPIEmail>> {
    return []                               // эндпоинта emails нет
  }

  // GET /repos/{org_slug}/{repo_slug}
  public override async fetchRepository(owner, name): Promise<IAPIFullRepository | null> {
    try {
      const r = await this.request(this.endpoint, 'GET', `repos/${owner}/${name}`)
      if (r.status === HttpStatusCode.NotFound) return null
      return toIAPIFullRepositoryFromSourceCraft(await parsedResponse(r))
    } catch (e) { log.warn(...); return null }
  }
  public override async fetchRepositoryIfAccessible(owner, name) {
    const r = await this.request(this.endpoint, 'GET', `repos/${owner}/${name}`)
    if (r.status === HttpStatusCode.NotFound) return null
    return toIAPIFullRepositoryFromSourceCraft(await parsedResponse(r))
  }

  // GET /me/repos?page_size=100&page_token=<token>, стоп когда next_page_token отсутствует
  public override async streamUserRepositories(
    callback: (repos: ReadonlyArray<IAPIRepository>) => void
    /* affiliation?, options? игнорируются; continue не вызывается */
  ) {
    try {
      let pageToken: string | undefined
      do {
        const qs = new URLSearchParams({ page_size: '100' })
        if (pageToken) qs.set('page_token', pageToken)
        const r = await this.request(this.endpoint, 'GET', `me/repos?${qs}`)
        const page = await parsedResponse<IListMyRepositoriesResponse>(r)
        callback((page.repositories ?? []).map(toIAPIRepositoryFromSourceCraft))
        pageToken = page.next_page_token || undefined
      } while (pageToken !== undefined)
    } catch (e) { log.warn(`streamUserRepositories failed`, e) }
  }

  public override async fetchRepositoryCloneInfo(owner, name, protocol) {
    const r = await this.request(this.endpoint, 'GET', `repos/${owner}/${name}`)
    if (r.status === HttpStatusCode.NotFound) return null
    const repo = await parsedResponse<ISourceCraftAPIRepository>(r)
    return {
      url: protocol === 'ssh' ? (repo.clone_url?.ssh ?? '') : (repo.clone_url?.https ?? ''),
      defaultBranch: repo.default_branch ?? '',
    }
  }

  // ---- Заглушки этапа-1 ----
  public override async fetchAllOpenPullRequests() { return [] }
  public override async fetchUpdatedPullRequests() { return [] }
  public override async fetchIssues() { return [] }
  public override async fetchCombinedRefStatus() { return null }
  public override async fetchRefCheckRuns() { return null }          // → IAPIRefCheckRuns|null
  public override async fetchPRWorkflowRunsByBranchName() { return null }
  public override async fetchWorkflowRunJobs() { return null }
  public override async fetchProtectedBranches() { return [] }
  public override async fetchOrgs() { return [] }                     // НЕ user/orgs; /me/orgs не мапим
  public override async fetchMentionables() { return null }
  public override async fetchPushControl() { return { /* permissive, как Forgejo */
    pattern: null, required_signatures: false, required_status_checks: [],
    required_approving_review_count: 0, required_linear_history: false,
    allow_actor: true, allow_deletions: true, allow_force_pushes: true } }
  public override async createRepository() { throw new Error('SourceCraft: создание репозитория не поддерживается') }
  public override async forkRepository() { throw new Error('SourceCraft: fork не поддерживается') }
  public override async getFetchPollInterval(): Promise<number | null> { return null }
  public override async fetchUserCopilotInfo(): Promise<undefined> { return undefined }
  public override async fetchFeatureFlags(): Promise<undefined> { return undefined }

  // опционально: 401 на SourceCraft → токен отозван (как Forgejo)
  protected override isThirdPartyTokenRejected(response: Response) {
    return response.status === HttpStatusCode.Unauthorized
  }
}
```

   - `API`-база **не имеет** `apiType`. `ForgejoAPI` имеет
     `protected get apiType(): RegisteredApiType`. У `SourceCraftAPI`
     `'sourcecraft'` **не** `RegisteredApiType`; **не** добавлять `apiType`,
     если оно не нужно. Базовые `getProvider`/`getThirdPartyOAuthApp` работают
     только с `RegisteredApiType`.
   - **`fetchUser`** (~3206) **всегда** зовёт `fetchAccount + fetchEmails +
     fetchUserCopilotInfo + fetchFeatureFlags`; без переопределений
     `fetchFeatureFlags` сделает `GET /desktop_internal/features` на SourceCraft.
     `fetchUserCopilotInfo`-база выходит рано (не dotcom/GHE), но переопределить.
   - `isThirdPartyTokenRejected`-база `false`. `setToken` в sign-in зовёт
     `fetchUser(..., UnknownLogin.InitialAuthFetch)` → `manageAccountToken=false`
     → `isThirdPartyTokenRejected` не сработает на первичном входе.
   - Что `fetchUser` кладёт в `Account`: `endpoint`, `apiType='sourcecraft'`,
     `token`, `user.name || user.login`, `user.plan?.name` (пусто), Copilot
     пусто. **`fetchEmails→[]`.**
   - `probeRemoteRepositoryAccount` (`repository-matching.ts`) зовёт
     `api.fetchRepositoryIfAccessible(owner, name)` и для `.wiki` —
     `name.wiki` → SourceCraft 404 → null. **НЕ ПРОВЕРЕНО** `.wiki` у SourceCraft;
     на этапе-1 безопасно (null).

10. **`instantiateAPI`** (~4728): `case 'sourcecraft': return new
    SourceCraftAPI(endpoint, token, login, manageAccountToken);`
    `default: assertNever`. `API.fromAccount(account)` → `instantiateAPI`.
    `fetchUser(endpoint, 'sourcecraft', token, ...)`.

11. **`fetchRepositoryCloneInfo`** сигнатура базы `(owner, name, protocol:
    GitProtocol|undefined)`. `protocol==='ssh'`. 

12. `app/src/lib/endpoint-api-type-registry.ts`: **ничего не менять.**
    `RegisteredApiType` без `'sourcecraft'`; `isRegisteredApiType('sourcecraft')
    → false`; `registerSelfHostedAccountEndpoint(account)` no-op;
    `getRegisteredApiType(SourceCraftAPIEndpoint) → undefined`;
    `getRegisteredEndpoint/findRegisteredEndpointForHost → undefined` для
    sourcecraft-хостов. `apiPathSuffixes` без sourcecraft.
    `knownThirdPartyHosts` (api.ts ~3554): **опционально** добавить
    `'git.sourcecraft.dev'`, чтобы `isGitHubHost` не делал `HEAD .../meta`
    (`isKnownThirdPartyHost`); это **не** требуется планом.
    `regex /(^|\.)(bitbucket|gitlab|codeberg|forgejo|gitea)\./` **не** включает
    sourcecraft — см. опциональный пункт выше.

### 3.3. `app/src/lib/third-party-oauth-token.ts` (knock-on компиляции!)

13. **`revokeAccountToken`** (~280; `default: assertNever`): `case
    'sourcecraft': return true`. **Не реализуем отзыв PAT** (нет id токена).
    `removeAccount`→`revokeAccountToken(current, AbortSignal.timeout(30_000))`
    в `app-store._removeAccount`. 
14. **`renewAccountToken`** (~99-109; `renewToken`, `CredentialSessions`):
    после `if (apiType==='dotcom'||apiType==='enterprise')`, `apiType` теперь
    `'bitbucket'|'gitlab'|'forgejo'|'gitea'|'sourcecraft'`, передаётся в
    `refreshThirdPartyOAuthToken(apiType: RegisteredApiType...)` → **ошибка
    TS.** Добавить сужение: `if (apiType === 'sourcecraft') return
    Promise.reject(new OAuthRefreshRejectedError())` (PAT не refreshable;
    `CredentialSessions.isRefreshable` проверяет `refreshToken!==undefined`, а
    `addAccount(account)` кладёт `{accessToken}` без `refreshToken`, поэтому
    **runtime renewal не вызывается**, но компиляция требует ветки).
    `OAuthRefreshRejectedError` импортирован из `./oauth-token`.
15. **`isThirdPartyOAuthAccount`** (~87; `getProvider(apiType:
    RegisteredApiType)`): добавить `apiType !== 'sourcecraft'`. Иначе TS-ошибка
    и runtime `assertNever`. Используется в
    `app/src/lib/stores/legacy-account-credential.ts`. 
16. **Не строить OAuth-ветки.** `getProvider(apiType: RegisteredApiType)`
    (`assertNever`), `getThirdPartyOAuthApp(RegisteredApiType)`
    (`ThirdPartyOAuthApps` keyed `RegisteredApiType`), `exchangeThirdPartyOAuthToken(
    RegisteredApiType)` — `'sourcecraft'` не добавлять. `revokeGitLabToken`. 

### 3.4. `app/src/lib/endpoint-capabilities.ts` — **`isGHES`!**

17. `isGHES(ep) = !isDotCom && !isGHE && !isBitbucketCloud && !isGitLabCloud
    && !isCodebergCloud && !isGiteaCloud && getRegisteredApiType(ep)===undefined`.
    SourceCraft **не** в списке и **не** в registry → **`isGHES(
    SourceCraftAPIEndpoint) === true`.** Утверждение «isGHES уже false»
    **неверно для этого форка.** Проверены вызыватели: `email.ts`
    (`getStealthEmailHostForEndpoint` → `users.noreply.api.sourcecraft.tech`
    вместо `[unknown email]`; `getStealthEmailForUser` line 122),
    `app-store.ts` `getCopilotSettingsAccounts`, `avatar.tsx`, `email.ts`,
    `group-repositories.ts`, `endpoint-capabilities.endpointSatisfies`
    (`supportsAvatarsAPI`, `supportsRerunningChecks`...), `copilot.tsx`,
    `getOAuthAuthorizationURL` (`!isGHES`), `sign-in-store.setEndpoint`,
    `short-lived-token-rollout`. 
18. **Изменение (обязательно для `email.ts`, §3.5-таблица):** добавить в `isGHES`
    `&& ep !== SourceCraftAPIEndpoint`. (`isGHE`, `isDotCom`, `isGitLabCloud`,
    `isCodebergCloud`, `isGiteaCloud`, `isBitbucketCloud`, `isGist` — без
    изменений. `getEndpointKind` использует **`isGHE`**, не `isGHES`, и всё
    равно `'generic'`.) 
19. **`app/src/lib/email.ts`:** после п.18 ничего добавлять не нужно. SourceCraft
    падает в `[unknown email]`, как Bitbucket/GitLab (`getStealthEmailForUser`
    → `getLegacyStealthEmailForUser(login,endpoint)` → `${login}@[unknown
    email]`). `fetchEmails→[]`, `account.emails=[]`. 

### 3.5. `app/src/lib/remote-parsing.ts` — **SSH-парсинг (не в прежнем плане!)**

20. `parseRemote(url)`. `IGitRemoteURL{protocol,hostname,port,owner,name}`.
    `remoteRegexes`. SSH-ветки требуют **`git@`**: `git@host:owner/name`,
    `ssh://git@host[:port]/owner/name`. **SourceCraft `ssh://ssh.sourcecraft.
    dev[:443]/org/repo.git` БЕЗ `git@` → `parseRemote` возвращает `null`.**
    Проверено запуском regex. Это ломает §3.4/§3.6 для SSH-clone и план про
    SSH-совпадение. **Добавить SSH-regex с опциональным user:**

```ts
{
  protocol: 'ssh',
  regex: new RegExp(
    `^ssh://(?:[^@/]+@)?${hostnamePattern}(?::\\d+)?/${ownerAndNamePattern}${gitSuffixPattern}$`
  ),
}
```
    (`port` для ssh всё равно `null` — `protocol==='https' ? parseWebPort : null`.)
    Офиц. SourceCraft-форма без `git@`; поддерживать и `ssh://git@...`.
    `hostnamePattern`, `ownerAndNamePattern`, `gitSuffixPattern` уже есть.
    `scp-like` `git@ssh.sourcecraft.dev:org/repo.git` уже работает.
    `parseSSHRemote` (`ssh://` без `git@`) уже ок; `resolveSSHRemoteAlias`
    переписывает в `git@hostname:path`; `getResolvedSSHRemoteUrl`. 
21. **`asHost(remote)`** = `hostname` + `:port`. `getRemoteWebHost`
    (`repository-matching.ts`): HTTPS → `asHost`; SSH → `hostname` (порт
    отброшен). 

### 3.6. `app/src/lib/repository-matching.ts`

22. **`remoteMatchesEndpoint(remote, endpoint)`** (~197): `html =
    new URL.URL(getHTMLURL(endpoint))`; HTTPS `remoteHost===html.host`,
    SSH `remoteHost===html.hostname`. SourceCraft **HTTPS** `git.sourcecraft.
    dev` совпадёт (п.§3.2(8)). **SSH `ssh.sourcecraft.dev` — нет.** Добавить:

```ts
if (endpoint === SourceCraftAPIEndpoint) {
  const sourcecraftHosts = [SourceCraftGitDomain, SourceCraftSSHDomain]
  return remote.protocol === 'https'
    ? sourcecraftHosts.includes(remoteHost)
    : sourcecraftHosts.includes(remoteHost)   // hostname без порта
}
```
    Минимум `remoteHost===SourceCraftSSHDomain`. SSH-порт `:443` для sourcecraft
    отброшен `getRemoteWebHost`. 
23. `matchGitHubRepository(accounts, remote)` → `parseRemote` (нужно §3.5(20)) +
    `remoteMatchesEndpoint`. 
24. `probeRemoteRepositoryAccount` → `API.fromAccount(account)` →
    `SourceCraftAPI.fetchRepositoryIfAccessible`. 
25. `chooseAccountForRemoteRepository`: `type = apiType==='dotcom'||
    'enterprise' ? 'github' : apiType`. SourceCraft `account.apiType` →
    `type='sourcecraft'`, `new GitHubRepository(name, type, new Owner(owner,
    endpoint, -1, undefined, type), -1)`. `RepoType`+sourcecraft ок. 
26. `toAnonymousMatch` → `deriveApiType(endpoint)`. 
27. `deduceRepositoryType(url)`. 

### 3.7. `app/src/lib/trampoline/third-party-git-auth.ts`

28. **`accountToGitCredential(account)`**: поле **`IGitAccount.login`, не
    `username`.** `case 'forgejo': case 'gitea':` возвращает
    `{login,endpoint,token}`; `default` возвращает `account`. Добавить
    `case 'sourcecraft':` в группу `forgejo/gitea` (`login=account.login`,
    `token=PAT`). Фактически `default` уже вернул бы `account`, но явно. 
29. `credWithAccount` (`trampoline-credential-helper.ts`): `new Map(c).set(
    'username', a.login).set('password', a.token)`. **Git username для
    SourceCraft — произвольный** (§1), `account.login` подойдёт. 
30. `rememberAccountCredential(token, getCredentialUrl(cred))` keyed by
    `credentialUrl.origin`; `isAccountCredential`. 

### 3.8. `app/src/lib/trampoline/trampoline-credential-helper.ts`

31. **`isSameOrigin(url, endpoint)`** (~143): `new URL(getHTMLURL(endpoint))
    .origin === url.origin`. SourceCraft **HTTPS** `https://git.sourcecraft.
    dev` совпадёт после §3.2(8). **SSH — нет.** Добавить ветку
    `endpoint === SourceCraftAPIEndpoint → url.hostname===SourceCraftGitDomain
    || url.hostname===SourceCraftSSHDomain`. План предлагает «https-порт 443».
    SSH git credential-helper зовётся редко (ssh-agent), но ветку оставить. 
    `isSameOrigin(credentialUrl, repositoryEndpoint)` вызывается с
    `repositoryEndpoint=repository.gitHubRepository.endpoint` =
    `SourceCraftAPIEndpoint`. Также `isSameOrigin(credentialUrl,
    fallbackAccount.endpoint)`. 
32. **`getEndpointKind`** (~238): `isGist`→generic; `isDotCom`; `isGHE`;
    `wwwauth` realm `GitHub`→enterprise / `(GitLab|Gitea|Atlassian Bitbucket)
    →generic`; **`findGitHubTrampolineAccount(store, endpoint)`**. 
33. **`findGitHubTrampolineAccount`** (`find-account.ts`): `new
    URL(getHTMLURL(a.endpoint)).origin === new URL(remoteUrl).origin`. После
    §3.2(8) для SourceCraft-аккаунта `https://git.sourcecraft.dev`. 
    **HTTPS** remote совпадёт; **SSH** — нет. `findGitHubTrampolineAccount`
    используется в `getEndpointKind`, `getCredential`. SourceCraft `apiType
    !==dotcom/enterprise` → `getEndpointKind` `'generic'`. **НЕ ПРОВЕРЕНО**
    нужно ли расширять `find-account.ts`; на этапе-1 credentials для HTTPS
    работают через `isSameOrigin`+`getEndpointKind='generic'`. SSH-clone идёт
    через ssh-agent, а не credential-helper. 
34. `getEndpointKind` возвращает `'generic'` для `git.sourcecraft.dev`:
    `isGHE` false, `isDotCom` false, не GitHub-realm, `findGitHubTrampolineAccount
    →sourcecraft→generic`, `credentialUrl.protocol!=='https'→generic`,
    `isGitHubHost(endpoint)→false/undefined→generic`. См. §3.4(12) про
    `knownThirdPartyHosts`. 
35. `getEndpointForRemote(remote, candidates)` → `remoteMatchesEndpoint`, иначе
    `getAPIEndpoint('https://'+host)`. `getAPIEndpoint`→
    `getThirdPartyCloudAPIEndpointForHost` (§3.2(7)). 
36. `getAPIEndpoint(url)`. 

### 3.9. Sign-in — `app/src/lib/stores/sign-in-store.ts`

37. Импорт `SourceCraftAPIEndpoint`, `SourceCraftWebURL`. 
38. **`SelfHostedApiType = 'gitlab'|'forgejo'|'gitea'`**; `isSelfHostedApiType`.
    **`ITokenEntryState.apiType` сейчас `SelfHostedApiType`.** План:
    `export type TokenEntryApiType = SelfHostedApiType | 'sourcecraft'`;
    `ITokenEntryState.apiType: TokenEntryApiType`. `IEndpointEntryState.apiType`
    остаётся `'enterprise'|SelfHostedApiType`. 
39. **`AccountSettingsSignInKind`**: `'dotcom'|'enterprise'|'bitbucket'|
    'gitlab'|'codeberg'|'gitea'|{selfHosted}` (**нет 'forgejo'**). Добавить
    `'sourcecraft'`. 
40. `friendlySelfHostedName(apiType: SelfHostedApiType)` — оставить. **Добавить
    `friendlyTokenEntryName(apiType: TokenEntryApiType)`**, `case 'sourcecraft'
    → 'SourceCraft'`. Использовать в `renderTokenEntryStep`
    (`app/src/ui/sign-in/sign-in.tsx` ~222, сейчас `friendlySelfHostedName(
    apiType)`) и `toTokenSignInError`. 
41. `selfHostedTokenScopes` `Record<SelfHostedApiType,string[]>` →
    **`Record<TokenEntryApiType,string[]>`**, `sourcecraft: ['repository']`
    (SourceCraft scopes = роли; минимум «Просмотр репозитория»; текст UI
    `'repository'`). `sign-in.tsx` `selfHostedTokenScopes[apiType].join(', ')`. 
42. `getSelfHostedTokenSettingsURL(webBaseUrl, apiType)` → `TokenEntryApiType`;
    `case 'sourcecraft':` → **`https://sourcecraft.dev/portal/docs/ru/sourcecraft/
    security/pat`** (или `.md`; §1.2). `webBaseUrl` для sourcecraft =
    `SourceCraftWebURL`, но URL доки фиксирован. 
43. `toTokenSignInError(e, apiType: TokenEntryApiType, endpoint, webBaseUrl)`.
    `name=friendlyTokenEntryName`. `selfHostedTokenScopes[apiType]`. 401→token
    rejected; 403→scopes; 404→...; `APIError`. 
44. **`beginSourceCraftSignIn(resultCallback?)`**: `kind: SignInStep.TokenEntry`,
    `endpoint: SourceCraftAPIEndpoint`, `webBaseUrl: SourceCraftWebURL`,
    `apiType: 'sourcecraft'`, `error:null`, `loading:false`, `resultCallback ??
    noop`. **Нет EndpointEntry.** 
45. **`setToken(token)` без изменений логики.** `kind!==TokenEntry→fatalError`.
    `fetchUser(endpoint, apiType='sourcecraft', token, UnknownLogin.
    InitialAuthFetch)`. `toTokenSignInError`. `accountStore.addAccount(account)`
    (credential `{accessToken}`). `addAccount` `apiTypeConflictFor` +
    `registerSelfHostedAccountEndpoint`(no-op) + `deriveApiType`... 
    `friendlyApiTypeName('sourcecraft')`. `emitAuthenticate`, `Success`. 
46. **`apiTypeToOAuthProvider`** `OAuthProvider = RepoType`; `RepoType`+
    `sourcecraft`. `default: assertNever`. `case 'sourcecraft': return
    'sourcecraft'`. **Браузерный флоу для SourceCraft не запускается, но
    компиляция.** **KNOCK-ON:**
    - `getOauthAuthorizationURL(oauthProvider: RepoType...)` switch
      `default: assertNever` → добавить `case 'sourcecraft': return
      fatalError('SourceCraft не поддерживает OAuth')` (`fatalError` импортирован).
    - `exchangeOAuthCode(oauthProvider, ...)`: `oauthProvider!=='github' →
      exchangeThirdPartyOAuthToken(oauthProvider: RegisteredApiType...)`.
      `sourcecraft` не `RegisteredApiType`. Сузить `if (oauthProvider===
      'sourcecraft') return fatalError(...)`. 
    - `exchangeThirdPartyOAuthToken(RegisteredApiType...)`. 
47. **`beginSignInForAccount(endpoint, login, resultCallback?)`** (`kind:
    Authentication`, `apiType: deriveApiType(endpoint)`). **После §3.2(5)
    `deriveApiType(SourceCraftAPIEndpoint)==='sourcecraft'`, `kind=Authentication`
    → UI покажет «Continue with browser» → `authenticateWithBrowser`.**
    `showAccountSignInDialog`→`_beginSignInForAccount`;
    `repository-account-dialog.tsx` использует его. **Рекомендация:** в
    `beginSignInForAccount`, если `deriveApiType(endpoint)==='sourcecraft'`,
    `return this.beginSourceCraftSignIn(resultCallback)`; иначе `fatalError`
    в `authenticateWithBrowser` для sourcecraft. (`beginSignInForAccount` НЕ
    в прежнем плане.) 
48. **`app/src/ui/sign-in/sign-in.tsx`**: `friendlyTokenEntryName`;
    `selfHostedTokenScopes`; `getSelfHostedTokenSettingsURL`. 

### 3.10. `app/src/lib/stores/app-store.ts`

49. `_beginSourceCraftSignIn(resultCallback?)` →
    `signInStore.beginSourceCraftSignIn(resultCallback)`. (Рядом с
    `_beginGiteaSignIn` ~11224.) 
50. `_showAccountSettingsSignIn(kind)` (~11435): `...else if (kind===
    'gitea')...else if (kind==='sourcecraft') this._beginSourceCraftSignIn(
    onResult); else if (typeof kind==='object')...`. 
51. `beginSignInForEndpoint(endpoint, onResult)` (~11578): cloud-endpoint
    сравнения. `else if (endpoint === SourceCraftAPIEndpoint) return
    this._beginSourceCraftSignIn(onResult);`. Импорт `SourceCraftAPIEndpoint`.
    (`SourceCraftAPIEndpoint` не зарегистрирован → иначе `_beginEnterpriseSignIn`.)
52. `_getPullRequestCreationURL(...): string` (~12452; `default: assertNever`).
    **Возвращает `string`, НЕ `string | null`.** `case 'sourcecraft': return
    null` **не компилируется.** **Сменить возвращаемый тип на `string |
    null`.** Единственный caller (~12444 `_openPullRequestOnWeb`)
    `await this._openInBrowser(url)`; `_openInBrowser(url: string)` (10633) →
    `if (url !== null) await this._openInBrowser(url)`. `case 'sourcecraft':
    return null`. **PR-URL SourceCraft НЕ ПРОВЕРЕН; заглушка.** 
53. `_removeAccount` → `revokeAccountToken(current, ...)` (§3.3(13)). 
54. `showSignInForEndpoint(endpoint)` → `beginSignInForEndpoint` (§3.10(51)). 
55. `getRepositoriesForAccountHost`, `getAccountForRepository`... `Owner.
    endpoint` = `SourceCraftAPIEndpoint`, `usesGenericCredentials`... 
    **НЕ ПРОВЕРЕНО** детально, но по образцу `gitea`. 

### 3.11. `app/src/ui/dispatcher/dispatcher.ts`

56. **`showSourceCraftSignInDialog(resultCallback?)`** (по образцу
    `showGiteaSignInDialog` ~2337 / `showCodebergSignInDialog`):
    `_beginSourceCraftSignIn(rc)` + `_showPopup({type: PopupType.SignIn})`. 
57. **`getIssueCreationPath(repoType)`** (~3649; `case 'gitea'→'issues/new'`,
    `assertNever`). `RepoType`+`sourcecraft` → **ошибка.** Добавить `case
    'sourcecraft'`. **URL создания issue SourceCraft НЕ ПРОВЕРЕН.**
    `'issues/new'` placeholder; на этапе-1 можно не показывать.
    `openIssueCreationPage`. **НЕ указано в таблице прежнего плана.** 
58. `showAccountSettingsSignIn(kind)`. 

### 3.12. `app/src/lib/stores/accounts-store.ts`

59. **`friendlyApiTypeName(apiType)`** (~157; полное покрытие, **без `default`**
    → ошибка при `AccountAPIType`+sourcecraft). `case 'sourcecraft': return
    'SourceCraft'`. 
60. **`getCloudEndpointForApiType(type: RegisteredApiType)`** (~132;
    `assertNever`) — `'sourcecraft'` не `RegisteredApiType`, не трогать.
    `isRegisteredApiType('sourcecraft')→false`. 

### 3.13. `app/src/lib/third-party-oauth-token.ts` (повтор) — см. §3.3. 

### 3.14. `app/src/lib/commit-url.ts`

61. `createCommitURL(...): string | null`. Два `switch` `default: assertNever`.
    `case 'sourcecraft': return null`. `RepoType`. (§5.) Callers уже умеют
    `null`; скрывать битую кнопку. **web-URL коммитов SourceCraft НЕ
    ПРОВЕРЕН.** 

### 3.15. UI-переключатели `case 'gitea'` → добавить `case 'sourcecraft'`

Все перечисленные (`app/src`, проверено grep, 33 места + §3.11(57) +
§3.9/3.3 кнок-оны). Точные строки для sourcecraft:

| Файл | Что вернуть |
|---|---|
| `app/src/main-process/menu/build-default-menu.ts` ~751 | `'on SourceCraft'` |
| `app/src/ui/history/selected-commits.tsx` ~622 | `'View on SourceCraft'` |
| `app/src/ui/history/commit-list.tsx` ~1023 | `'View on SourceCraft'` |
| `app/src/ui/pull-request-quick-view.tsx` ~198 | `'View on SourceCraft'` |
| `app/src/ui/open-pull-request/pull-request-files-changed.tsx` ~163 | `'View on SourceCraft'` |
| `app/src/ui/branches/branch-list-item-context-menu.tsx` ~130 | `'View branch on SourceCraft'` |
| `app/src/ui/branches/branch-list-item-context-menu.tsx` ~150 | `'View Pull Request on SourceCraft'` |
| `app/src/ui/branches/pull-request-list-item-context-menu.tsx` ~47 | `'View Pull Request on SourceCraft'` |
| `app/src/ui/toolbar/push-pull-button.tsx` ~659 | `'to SourceCraft'` |
| `app/src/ui/changes/commit-message-avatar.tsx` ~598 | `'SourceCraft account'` |
| `app/src/ui/changes/no-changes.tsx` ~337 | `['on SourceCraft', sourcecraft]` |
| `app/src/ui/changes/no-changes.tsx` ~677 | `'SourceCraft'` |
| `app/src/ui/open-pull-request/open-pull-request-dialog.tsx` ~39 | `'SourceCraft'` |
| `app/src/ui/repositories-list/repository-list-item-context-menu.ts` ~238 | `'View on SourceCraft'` |
| `app/src/ui/invalidated-token/invalidated-token.tsx` ~94 | `case 'sourcecraft': dispatcher.showSourceCraftSignInDialog(); break` |
| `app/src/ui/lib/git-email-not-found-warning.tsx` ~109 | `'SourceCraft'` |
| `app/src/ui/lib/configure-git-user.tsx` ~246 | `'SourceCraft'` |
| `app/src/ui/lib/git-config-user-form.tsx` ~190 | `'(SourceCraft)'` |
| `app/src/ui/change-repository-alias/change-repository-alias-dialog.tsx` ~89 | `' on SourceCraft'` |
| `app/src/lib/commit-url.ts` ~26, ~45 | `null` |
| `app/src/lib/stores/app-store.ts` ~12490 (PR creation URL) | `case 'sourcecraft': return null` + `string|null` (§3.10(52)) |
| `app/src/lib/trampoline/third-party-git-auth.ts` ~44 | `case 'sourcecraft'` (§3.7(28)) |
| `app/src/lib/third-party-oauth-token.ts` ~295 | `case 'sourcecraft': return true` |
| `app/src/lib/stores/sign-in-store.ts` | `apiTypeToOAuthProvider→'sourcecraft'`; `getOauthAuthorizationURL case sourcecraft` (§3.9(46)) |
| `app/src/ui/dispatcher/dispatcher.ts` ~3657 | `case 'sourcecraft'` (§3.11(57)) |

Также `invalidated-token.tsx` `Pick<Dispatcher,...>` += `'showSourceCraftSignInDialog'`.

**`app/src/ui/octicons/repository-icon.ts` `iconForRepository` НЕ переключается
по `RepoType`.** `RepositoryIcons` `keyof typeof octicons` (**`octicons.
generated`**); кастомный `sourcecraft` из `index.ts` в этот список **не**
добавить без правки generated. Использовать `sourcecraft` в `no-changes`;
`repository-icon.ts` менять не обязательно. 

### 3.16. `app/src/ui/octicons`

- Новый `app/src/ui/octicons/sourcecraft.ts`: `export const sourcecraft:
  OcticonSymbolVariant = { w, h, p: [...], mult? }`. **Офиц. иконки нет**;
  простой авторский глиф. (`OcticonSymbolVariant`/`OcticonSymbol`.)
- `app/src/ui/octicons/index.ts` += `export { sourcecraft }`. 
- `no-changes.tsx`: импорт `sourcecraft`; `['on SourceCraft', sourcecraft]`. 

### 3.17. Clone tab — `app/src/ui/clone-repository/clone-repository.tsx`

По образцу `giteaTabState`, но `CloneRepositoryTab.SourceCraft`:

- `sourcecraftTabState: IGitHubTabState`, `kind: 'sourcecraft'`;
- `initializePath` += `withDefaultPath(state.sourcecraftTabState,
  Tab.SourceCraft)`;
- `getAccountAPIType` += `case CloneRepositoryTab.SourceCraft: return
  'sourcecraft'` (`AccountAPIType|'generic'`);
- `getTabName` += `'SourceCraft'`; `getTabId` generic `tab-${tab}`;
- `renderActiveTab` += `case CloneRepositoryTab.SourceCraft` в общий блок
  (`CloneGithubRepository`, `api-repositories-store`, `getGitHubTabState`);
- `getGitHubTabState`, `setTabState`, `setGitHubTabState`, `getSignInAction`
  (`dispatcher.showSourceCraftSignInDialog()`); `getFilteredTabs`;
  `getAccountsForTab` (`account.apiType==='sourcecraft'`).
- `api-repositories-store` универсален (`API.fromAccount` → `SourceCraftAPI`),
  `streamUserRepositories`; `continue` не вызывается; ключ `clone_url`. 
- `selectedCloneRepositoryTab` in-memory; `CloneRepositoryTab`-нумерация не
  персистится. 

---

## 4. Чек-лист компиляции (knock-on `AccountAPIType`/`RepoType`)

`tsc` ловит exhaustive `assertNever`. Обязательные `case 'sourcecraft'`:

- `api.ts` `instantiateAPI`; `getHTMLURL`; `deriveApiType`; `getEndpointForRepository`;
  `getThirdPartyCloudAPIEndpointForHost`. 
- `third-party-oauth-token.ts` `revokeAccountToken`; `renewAccountToken`(суз.);
  `isThirdPartyOAuthAccount`(суз.). 
- `sign-in-store.ts` `apiTypeToOAuthProvider`; `getOauthAuthorizationURL`;
  `exchangeOAuthCode`(суз.); `friendlyTokenEntryName`; `selfHostedTokenScopes`;
  `getSelfHostedTokenSettingsURL`; `toTokenSignInError`; `ITokenEntryState.apiType`;
  `AccountSettingsSignInKind`; `TokenEntryApiType`. 
- `accounts-store.ts` `friendlyApiTypeName`. 
- `third-party-git-auth.ts` `accountToGitCredential`. 
- `endpoint-capabilities.ts` `isGHES`. 
- `repository-matching.ts` `remoteMatchesEndpoint`. 
- `trampoline-credential-helper.ts` `isSameOrigin`. 
- `app-store.ts` `_getPullRequestCreationURL`(`string|null`). 
- `commit-url.ts` `createCommitURL`. 
- `dispatcher.ts` `getIssueCreationPath`. 
- `github-repository.ts` `RepoType` + `deduceRepositoryType`. 
- `clone-repository.tsx` `CloneRepositoryTab`. 
- `build-default-menu.ts`; `no-changes.tsx`; `commit-list.tsx`; `selected-commits.tsx`;
  `pull-request-quick-view.tsx`; `pull-request-files-changed.tsx`;
  `branch-list-item-context-menu.tsx`; `pull-request-list-item-context-menu.tsx`;
  `push-pull-button.tsx`; `commit-message-avatar.tsx`; `open-pull-request-dialog.tsx`;
  `repository-list-item-context-menu.ts`; `invalidated-token.tsx`;
  `git-email-not-found-warning.tsx`; `configure-git-user.tsx`;
  `git-config-user-form.tsx`; `change-repository-alias-dialog.tsx`. 
- `remote-parsing.ts` `parseRemote`. 

---

## 5. Полный `grep -rn "case 'gitea'" app/src` (33) на момент сверки

`api.ts:4743`, `build-default-menu.ts:751`, `commit-url.ts:26`, `commit-url.ts:45`,
`accounts-store.ts:140`, `accounts-store.ts:169`, `app-store.ts:12490`,
`branch-list-item-context-menu.tsx:130`, `branch-list-item-context-menu.tsx:150`,
`pull-request-list-item-context-menu.tsx:47`, `change-repository-alias-dialog.tsx:89`,
`commit-message-avatar.tsx:598`, `no-changes.tsx:337`, `no-changes.tsx:677`,
`dispatcher.ts:3657`, `commit-list.tsx:1023`, `selected-commits.tsx:622`,
`invalidated-token.tsx:94`, `configure-git-user.tsx:246`, `git-config-user-form.tsx:190`,
`git-email-not-found-warning.tsx:109`, `open-pull-request-dialog.tsx:39`,
`pull-request-files-changed.tsx:163`, `repository-list-item-context-menu.ts:238`,
`push-pull-button.tsx:659`, `pull-request-quick-view.tsx:198`,
`third-party-git-auth.ts:44`, `third-party-oauth-token.ts:72`,
`third-party-oauth-token.ts:295`, `sign-in-store.ts:213`, `sign-in-store.ts:237`,
`sign-in-store.ts:365`, `sign-in-store.ts:632`. 
(`third-party-oauth-token.ts:72` — `RegisteredApiType`, **не** добавлять
`sourcecraft`. `sign-in-store.ts:632` — OAuth `getOauthAuthorizationURL`,
`case sourcecraft` throw, §3.9(46). `sign-in-store.ts:237` —
`getSelfHostedTokenSettingsURL`. `accounts-store.ts:140` — `RegisteredApiType`.)
**После добавления `'sourcecraft'` в `AccountAPIType`/`RepoType` запустить
`npx tsc` и добиться нуля ошибок; `grep` — страховка.**

---

## 6. Порядок работы

1. Ветка `feature/sourcecraft` от `main`. (Не клонировать; уже в репо.)
2. Прочитать `AGENTS.md`, `.github/CONTRIBUTING.md`,
   `.github/copilot-instructions.md`.
3. `npm install` в корне (package-lock; постустановочный скрипт тяжёлый — если
   падает, `npm install --ignore-scripts`). `tsc 5.8.3`/Node 22+; здесь Node
   26 доступен. 
4. Изменения: **3.1 (модели) → 3.2 api.ts → 3.3/3.4 knock-on → 3.5 remote
   → 3.6/3.7/3.8 трамполин → 3.9 sign-in → 3.10/3.11 app-store/dispatcher →
   3.12 accounts-store → 3.14 commit-url → 3.15/3.16 UI → 3.17 clone**. 
5. `npx tsc --noEmit -p tsconfig.json` (или `npm run compile:dev`). 
6. `grep -rn "case 'gitea'" app/src` сверка §5. 
7. `npm test`. 
8. Ручные проверки (если можно запустить приложение):
   - sign-in SourceCraft с реальным PAT (Доступ → Персональные токены доступа;
     роль ≥ «Просмотр репозитория»); 
   - вкладка **SourceCraft** в диалоге Clone: список `/me/repos`, пагинация; 
   - клонирование **приватного** репо по **HTTPS** (креды из trampoline,
     username произвольный + PAT); 
   - **push** в приватный репо; 
   - (опц.) SSH-clone `ssh://ssh.sourcecraft.dev...` (ssh-agent; `parseRemote`
     §3.5 + `remoteMatchesEndpoint` §3.6); 
   - invalidated token → `showSourceCraftSignInDialog`. 

---

## 7. Риски и типичные ошибки

- **Три домена.** НЕ возвращать `getHTMLURL=sourcecraft.dev`. Git-домен
  `git.sourcecraft.dev` обязателен. 
- **`isGHES`.** НЕ «уже false». `isGHES(SourceCraftAPIEndpoint)===true`.
  Исключить sourcecraft. 
- **`ForgejoAPI`.** В этом форке НЕ заглушка. `SourceCraftAPI extends API`. 
- **PR/issues stage-1** заглушки; `_getPullRequestCreationURL→null` (тип →
  `string|null`); `createCommitURL→null`; `getIssueCreationPath`. 
- **Пагинация `/me/repos`:** `page_size`/`page_token`, `{repositories,
  next_page_token}`. 
- **Slug, не `name`.** `OrganizationEmbedded` только `id`/`slug`. **Нет
  `has_issues`/`archived`/`web_url`/`email`/`type`.** 
- **Строковый `id`** → `deriveNumericAccountId(id)` из
  `app/src/lib/derive-numeric-account-id.ts`. 
- **`IAPIFullIdentity` не экспортируется.** 
- **`IGitAccount.login`, не `username`.** 
- **SSH без `git@`, `ssh://ssh.sourcecraft.dev[:443]`.** `parseRemote` не
  парсит → расширить. `remoteMatchesEndpoint`/`isSameOrigin` SSH-domain. 
- **Не строить OAuth.** PAT-only. `apiTypeToOAuthProvider→'sourcecraft'`
  только для компиляции + `case sourcecraft` в `getOauthAuthorizationURL`/
  `exchangeOAuthCode`. `beginSignInForAccount` sourcecraft→TokenEntry. 
- `revokeAccountToken case sourcecraft→true`. `renewAccountToken` сузить. 
- `revokeAccountToken`, `removeAccount` — `prepare-team-pr` при PR. 
- §5 «скрывать битую кнопку», если URL `null`. 

---

## 8. Что остаётся **НЕ ПРОВЕРЕНО** (не выдавать за факт)

- Точный web-URL **коммитов / PR / веток / создания issue / создания PR** в
  интерфейсе SourceCraft. `createCommitURL→null`, `_getPullRequestCreationURL→
  null`, `getIssueCreationPath` placeholder. 
- Права репозитория: `Repository` **не** отдаёт `permissions`. → assume-can-write
  `{admin,push,pull:true}`. 
- `fetchProtectedBranches`; SourceCraft branch-protection → `[]`. 
- `fetchOrgs`/`/me/orgs` `Organization`↔`IAPIOrganization` маппинг → `[]`. 
- `.wiki` repos у SourceCraft. 
- Поведение **401 на `/me/repos`** (токен без scope) → `log.warn`, не падать;
  `isThirdPartyTokenRejected→401`. 
- **Scope** минимальный («Просмотр репозитория» / `repository`); роли в UI. 
- `GET /repos` (каталог публичных) — не нужно. 
- SSH **`:443`** vs без порта (офиц. без; `ssh.sourcecraft.dev`); поддерживать
  оба. 
- `Repository.last_updated` опционально; `default_branch` пуст для `is_empty`.
- `Organization` полная схема для `/me/orgs`. 
- `Link.type`, `ProfileStatus`, `RepositorySettings`, `RepoTemplate`. 
- `findGitHubTrampolineAccount` / `find-account.ts` SSH-sourcecraft. 
- `getIssueCreationPath` URL sourcecraft. 
- Поведение при **`http`** (не https) sourcecraft-хостах. 

---

## 9. Соответствие прежнему плану (сводка поправок)

Прежний §3.1–3.6 в целом верны. Ключевые **поправки**: Swagger путь/URL;
PAT-страница `.../security/pat` существует; `OrganizationEmbedded` только
`id`/`slug`; нет `has_issues`/`archived`/`web_url`/`email`/`type`; `name`
deprecated→slug; `deriveNumericAccountId` отдельный модуль; `IAPIFullIdentity`
не экспорт; `SourceCraftAPI extends API` (а не заглушечный `ForgejoAPI`);
`fetchUser` зовёт 4 метода; `renewAccountToken`/`isThirdPartyOAuthAccount`
knock-on; `isGHES` **не** false; `ITokenEntryState.apiType→TokenEntryApiType`;
`SelfHostedApiType` без sourcecraft; `friendlySelfHostedName→
friendlyTokenEntryName`; `AccountSettingsSignInKind` без forgejo/sourcecraft→+;
`OAuthProvider=RepoType` + `getOauthAuthorizationURL`/`exchangeOAuthCode`;
`beginSignInForAccount` sourcecraft; `_getPullRequestCreationURL` `string`→
`string|null`; `IGitAccount.login`; `getIssueCreationPath`; `repository-icon`;
SSH `parseRemote` без `git@`; `ssh.sourcecraft.dev` без `git@`;
`getEndpointForRepository`/`getThirdPartyCloudAPIEndpointForHost`/
`remoteMatchesEndpoint`/`isSameOrigin`; `RegisteredApiType` не расширять;
`repository-type` `RepoType`. 

Создавать PR в этом задании **не нужно**; для последующего PR —
`prepare-team-pr` skill + `.github/pull_request_template.md`.
