import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  SourceCraftAPIEndpoint,
  SourceCraftWebURL,
  SourceCraftGitDomain,
  SourceCraftSSHDomain,
  getHTMLURL,
  deriveApiType,
  getEndpointForRepository,
  getAPIEndpoint,
  SourceCraftAPI,
  toIAPIRepositoryFromSourceCraft,
  toIAPIFullRepositoryFromSourceCraft,
  API,
} from '../../src/lib/api'
import { parseRemote } from '../../src/lib/remote-parsing'
import { remoteMatchesEndpoint } from '../../src/lib/repository-matching'
import { isGHES } from '../../src/lib/endpoint-capabilities'
import { deriveNumericAccountId } from '../../src/lib/derive-numeric-account-id'
import { Account } from '../../src/models/account'

describe('SourceCraft verification', () => {
  it('domains and endpoint', () => {
    assert.equal(SourceCraftAPIEndpoint, 'https://api.sourcecraft.tech')
    assert.equal(SourceCraftWebURL, 'https://sourcecraft.dev')
    assert.equal(SourceCraftGitDomain, 'git.sourcecraft.dev')
    assert.equal(SourceCraftSSHDomain, 'ssh.sourcecraft.dev')
    assert.equal(
      getHTMLURL(SourceCraftAPIEndpoint),
      'https://git.sourcecraft.dev'
    )
    assert.equal(deriveApiType(SourceCraftAPIEndpoint), 'sourcecraft')
    assert.equal(isGHES(SourceCraftAPIEndpoint), false)
  })

  it('endpoint resolution', () => {
    assert.equal(
      getEndpointForRepository('https://git.sourcecraft.dev/org/repo.git'),
      SourceCraftAPIEndpoint
    )
    assert.equal(
      getEndpointForRepository('ssh://ssh.sourcecraft.dev/org/repo.git'),
      SourceCraftAPIEndpoint
    )
    assert.equal(
      getEndpointForRepository('ssh://ssh.sourcecraft.dev:443/org/repo.git'),
      SourceCraftAPIEndpoint
    )
    assert.equal(
      getEndpointForRepository('ssh://git@ssh.sourcecraft.dev/org/repo.git'),
      SourceCraftAPIEndpoint
    )
    assert.equal(
      getAPIEndpoint('https://git.sourcecraft.dev/org/repo'),
      SourceCraftAPIEndpoint
    )
    assert.equal(
      getAPIEndpoint('ssh://ssh.sourcecraft.dev/org/repo.git'),
      SourceCraftAPIEndpoint
    )
  })

  it('ssh parsing without git@', () => {
    assert.deepEqual(parseRemote('ssh://ssh.sourcecraft.dev/org/repo.git'), {
      protocol: 'ssh',
      hostname: 'ssh.sourcecraft.dev',
      port: null,
      owner: 'org',
      name: 'repo',
    })
    assert.deepEqual(
      parseRemote('ssh://ssh.sourcecraft.dev:443/org/repo.git'),
      {
        protocol: 'ssh',
        hostname: 'ssh.sourcecraft.dev',
        port: null,
        owner: 'org',
        name: 'repo',
      }
    )
  })

  it('remote matching', () => {
    const httpsRemote = parseRemote('https://git.sourcecraft.dev/org/repo.git')
    assert.ok(httpsRemote !== null)
    assert.equal(
      remoteMatchesEndpoint(httpsRemote, SourceCraftAPIEndpoint),
      true
    )
    const sshRemote = parseRemote('ssh://ssh.sourcecraft.dev/org/repo.git')
    assert.ok(sshRemote !== null)
    assert.equal(remoteMatchesEndpoint(sshRemote, SourceCraftAPIEndpoint), true)
  })

  it('numeric id', () => {
    assert.equal(typeof deriveNumericAccountId('abc'), 'number')
    assert.ok(deriveNumericAccountId('abc') > 0)
  })

  it('repository mapping', () => {
    const mapped = toIAPIRepositoryFromSourceCraft({
      id: 'x',
      slug: 'myrepo',
      name: 'ignored',
      default_branch: 'main',
      organization: { id: 'o', slug: 'myorg' },
      clone_url: {
        https: 'https://git.sourcecraft.dev/myorg/myrepo.git',
        ssh: 'ssh://ssh.sourcecraft.dev/myorg/myrepo.git',
      },
      web_url: 'https://sourcecraft.dev/myorg/myrepo',
      visibility: 'private',
      last_updated: '2024-01-01T00:00:00Z',
    })
    assert.equal(mapped.name, 'myrepo')
    assert.equal(mapped.owner.login, 'myorg')
    assert.equal(mapped.owner.avatar_url, '')
    assert.equal(mapped.owner.html_url, '')
    assert.equal(mapped.owner.type, 'User')
    assert.equal(
      mapped.clone_url,
      'https://git.sourcecraft.dev/myorg/myrepo.git'
    )
    assert.equal(mapped.ssh_url, 'ssh://ssh.sourcecraft.dev/myorg/myrepo.git')
    assert.equal(mapped.html_url, 'https://sourcecraft.dev/myorg/myrepo')
    assert.equal(mapped.private, true)
    assert.equal(mapped.has_issues, true)
    assert.equal(mapped.archived, false)
    assert.equal(mapped.pushed_at, '2024-01-01T00:00:00Z')
    assert.equal(mapped.fork, false)

    assert.equal(
      toIAPIRepositoryFromSourceCraft({
        id: 'x',
        slug: 'r',
        visibility: 'public',
      }).private,
      false
    )

    const full = toIAPIFullRepositoryFromSourceCraft({ id: 'x', slug: 'r' })
    assert.deepEqual(full.permissions, { admin: true, push: true, pull: true })
    assert.equal(full.parent, undefined)
  })

  it('instantiates SourceCraftAPI via API.fromAccount', () => {
    const api = API.fromAccount(
      new Account(
        'someone',
        SourceCraftAPIEndpoint,
        'sourcecraft',
        'PAT',
        [],
        '',
        1,
        'name'
      )
    )
    assert.ok(api instanceof SourceCraftAPI)
  })

  it('stage-1 stubs', async () => {
    const api = new SourceCraftAPI(SourceCraftAPIEndpoint, 'PAT', 'someone')
    assert.deepEqual(await api.fetchAllOpenPullRequests(), [])
    assert.deepEqual(await api.fetchUpdatedPullRequests(), [])
    assert.deepEqual(await api.fetchIssues(), [])
    assert.equal(await api.fetchCombinedRefStatus(), null)
    assert.equal(await api.fetchRefCheckRuns(), null)
    assert.equal(await api.fetchPRWorkflowRunsByBranchName(), null)
    assert.equal(await api.fetchWorkflowRunJobs(), null)
    assert.deepEqual(await api.fetchProtectedBranches(), [])
    assert.deepEqual(await api.fetchOrgs(), [])
    assert.equal(await api.fetchMentionables(), null)
    assert.deepEqual(await api.fetchEmails(), [])
    assert.equal(await api.fetchFeatureFlags(), undefined)
    assert.equal(await api.fetchUserCopilotInfo(), undefined)
    assert.equal(await api.getFetchPollInterval(), null)
    const pc = await api.fetchPushControl()
    assert.equal(pc.allow_actor, true)
    assert.equal(pc.allow_force_pushes, true)
    assert.equal(pc.allow_deletions, true)
    assert.equal(pc.required_signatures, false)
    assert.equal(pc.required_approving_review_count, 0)
    assert.deepEqual(pc.required_status_checks, [])
    assert.equal(pc.required_linear_history, false)
    assert.equal(pc.pattern, null)
    await assert.rejects(() => api.createRepository())
    await assert.rejects(() => api.forkRepository())
  })
})
