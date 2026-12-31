import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  ALL_MCP_TOOLS,
  ADMIN_MUTABLE_TABLES,
  analyzeOAuthConsentRequest,
  authenticateMcpRequest,
  buildCodexFallbackManifest,
  buildDownloadablePluginBundle,
  buildMarketplaceManifest,
  buildPluginIconSvg,
  buildPluginReadme,
  computePkceS256,
  createApiKey,
  createAuthorizationCode,
  createOAuthClient,
  createStandaloneDb,
  exchangeAuthorizationCode,
  getAuthorizationServerMetadata,
  getOAuthClient,
  getProtectedResourceMetadata,
  handleJsonRpcMessage,
  handleMcpHttpRequest,
  handleOAuthIntrospectRequest,
  hashPassword,
  hashSecret,
  consumeConfirmationToken,
  claimConfirmationById,
  introspectOAuthToken,
  issueClientCredentialsToken,
  queryAuditLogs,
  refreshOAuthToken,
  registerDynamicClient,
  revokeOAuthToken,
  updateToolPolicy
} from '../apps/mcp/dist/index.js';

function createTempMcpDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qke-mcp-test-'));
  const dbPath = path.join(dir, 'test.sqlite');
  process.env.DATABASE_DRIVER = 'sqlite';
  process.env.SQLITE_PATH = dbPath;

  const sqlite = process.getBuiltinModule('node:sqlite');
  const raw = new sqlite.DatabaseSync(dbPath);
  raw.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE qke_roles (id TEXT PRIMARY KEY, role_key TEXT NOT NULL UNIQUE, description TEXT);
    CREATE TABLE qke_permissions (id TEXT PRIMARY KEY, permission_key TEXT NOT NULL UNIQUE, description TEXT);
    CREATE TABLE qke_role_permissions (role_id TEXT NOT NULL, permission_id TEXT NOT NULL, PRIMARY KEY(role_id, permission_id));
    CREATE TABLE qke_users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, password_hash TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', last_login_at TEXT, created_at TEXT NOT NULL);
    CREATE TABLE qke_user_roles (user_id TEXT NOT NULL, role_id TEXT NOT NULL, PRIMARY KEY(user_id, role_id));
    CREATE TABLE qke_auth_sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_sha256 TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, revoked_at TEXT, last_seen_at TEXT, user_agent TEXT, ip_address TEXT, created_at TEXT NOT NULL);
    CREATE TABLE import_batches (id TEXT PRIMARY KEY, source_id TEXT, source_filename TEXT, source_sha256 TEXT, importer_version TEXT, status TEXT NOT NULL, report TEXT NOT NULL DEFAULT '{}', created_at TEXT, completed_at TEXT);
    CREATE TABLE quran_verses (id TEXT PRIMARY KEY, surah_number INTEGER NOT NULL, ayah_number INTEGER NOT NULL);
    CREATE TABLE qke_search_verse_documents (import_batch_id TEXT NOT NULL, source_record_key TEXT NOT NULL, surah_number INTEGER NOT NULL, ayah_number INTEGER NOT NULL, text_original TEXT NOT NULL, normalized_text TEXT NOT NULL, PRIMARY KEY(import_batch_id, source_record_key));
    CREATE TABLE quran_word_occurrences (id TEXT PRIMARY KEY, import_batch_id TEXT, source_record_key TEXT, verse_id TEXT, position INTEGER NOT NULL, source_text TEXT NOT NULL, canonical_occurrence_key TEXT);
    CREATE TABLE qke_search_word_documents (import_batch_id TEXT NOT NULL, source_record_key TEXT NOT NULL, surah_number INTEGER NOT NULL, ayah_number INTEGER NOT NULL, word_position INTEGER NOT NULL, text_original TEXT NOT NULL, normalized_text TEXT NOT NULL, PRIMARY KEY(import_batch_id, source_record_key));
    CREATE TABLE roots (id TEXT PRIMARY KEY, root_text TEXT NOT NULL UNIQUE);
    CREATE TABLE lemmas (id TEXT PRIMARY KEY, lemma_text TEXT NOT NULL UNIQUE);
    CREATE TABLE sources (id TEXT PRIMARY KEY, title TEXT NOT NULL, source_url TEXT, license_identifier TEXT, license_url TEXT, created_at TEXT NOT NULL);
    CREATE TABLE qke_morphology_source_datasets (id TEXT PRIMARY KEY, source_id TEXT NOT NULL, dataset_key TEXT NOT NULL UNIQUE, dataset_version TEXT NOT NULL, license_status TEXT NOT NULL DEFAULT 'pending', commercial_use_allowed INTEGER NOT NULL DEFAULT 0, redistribution_allowed INTEGER NOT NULL DEFAULT 0, license_reviewed_at TEXT, license_reviewed_by TEXT, license_reviewed_by_user_id TEXT, license_review_note TEXT, license_review_rationale TEXT, terms_url TEXT, terms_snapshot TEXT, file_sha256 TEXT, metadata TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL);
    CREATE TABLE qke_morphology_license_events (id TEXT PRIMARY KEY, dataset_id TEXT NOT NULL, previous_status TEXT, new_status TEXT NOT NULL, commercial_use_allowed INTEGER NOT NULL, redistribution_allowed INTEGER NOT NULL, terms_url TEXT NOT NULL, terms_snapshot TEXT NOT NULL, reviewer_user_id TEXT, reviewer_label TEXT NOT NULL, rationale TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE word_analyses (id TEXT PRIMARY KEY, word_occurrence_id TEXT NOT NULL, lemma_id TEXT, root_id TEXT, part_of_speech TEXT, features TEXT, review_status TEXT NOT NULL DEFAULT 'unreviewed', source_claim_id TEXT, source_dataset_id TEXT, source_record_key TEXT, source_analysis_key TEXT, source_version TEXT, confidence REAL, analysis_payload_sha256 TEXT, reviewed_at TEXT, reviewed_by TEXT, review_rationale TEXT);
    CREATE TABLE qke_morphology_review_events (id TEXT PRIMARY KEY, analysis_id TEXT NOT NULL, previous_status TEXT, new_status TEXT NOT NULL, reviewer_user_id TEXT, reviewer_label TEXT NOT NULL, rationale TEXT NOT NULL, source_reference_id TEXT, created_at TEXT NOT NULL);
    CREATE TABLE qke_pattern_collections (id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title_ar TEXT NOT NULL, title_en TEXT, description TEXT, collection_kind TEXT NOT NULL, matching_strategy TEXT NOT NULL DEFAULT 'manual', pattern_original TEXT NOT NULL, pattern_normalized TEXT, token_count INTEGER, generation_method TEXT NOT NULL DEFAULT 'manual', generation_version TEXT, review_status TEXT NOT NULL DEFAULT 'draft', metadata TEXT NOT NULL DEFAULT '{}', created_at TEXT, updated_at TEXT);
    CREATE TABLE qke_pattern_collection_verses (collection_id TEXT NOT NULL, import_batch_id TEXT NOT NULL, source_record_key TEXT NOT NULL, surah_number INTEGER NOT NULL, ayah_number INTEGER NOT NULL, match_excerpt TEXT, match_metadata TEXT NOT NULL DEFAULT '{}', position INTEGER NOT NULL, PRIMARY KEY(collection_id, position));
    CREATE TABLE qke_reading_bookmarks (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, surah_number INTEGER NOT NULL, ayah_number INTEGER NOT NULL, note TEXT, created_at TEXT NOT NULL, UNIQUE(user_id, surah_number, ayah_number));
  `);

  raw.prepare('INSERT INTO qke_roles VALUES (?, ?, ?)').run('r-admin', 'qke_administrator', 'Admin');
  const perms = [
    ['p1', 'qke.morphology.review.read'],
    ['p2', 'qke.morphology.review.decide'],
    ['p3', 'qke.morphology.license.review'],
    ['p4', 'qke.quran.import'],
    ['p5', 'qke.users.manage'],
    ['p6', 'qke.mcp.manage'],
    ['p7', 'qke.audit.read']
  ];
  for (const [id, key] of perms) {
    raw.prepare('INSERT INTO qke_permissions VALUES (?, ?, ?)').run(id, key, key);
    raw.prepare('INSERT INTO qke_role_permissions VALUES (?, ?)').run('r-admin', id);
  }
  raw.close();

  const db = createStandaloneDb();
  return { db, dir };
}

test('MCP supports API keys, Bearer PATs, scope enforcement, tool disabling, confirmations, and audit redaction', async (t) => {
  const { db, dir } = createTempMcpDb();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const adminId = 'admin-1';
  await db.query(
    "INSERT INTO qke_users (id, email, display_name, password_hash, status, created_at) VALUES ($1,$2,$3,$4,'active',$5)",
    [adminId, 'admin@example.com', 'Admin User', await hashPassword('StrongPassword123!'), new Date().toISOString()]
  );
  await db.query('INSERT INTO qke_user_roles (user_id, role_id) VALUES ($1,$2)', [adminId, 'r-admin']);

  // Seed 1 sample batch + verse
  await db.query(
    "INSERT INTO import_batches (id, status, completed_at) VALUES ('b1', 'imported', $1)",
    [new Date().toISOString()]
  );
  await db.query(
    "INSERT INTO qke_search_verse_documents VALUES ('b1', '1:1', 1, 1, 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ', 'بسم الله الرحمن الرحيم')"
  );
  // Canonical PostgreSQL schema stores verse text in the search projection, not quran_verses.
  await db.query("INSERT INTO quran_verses (id, surah_number, ayah_number) VALUES ('v1', 1, 1)");
  await db.query(
    "INSERT INTO quran_word_occurrences (id, import_batch_id, source_record_key, verse_id, position, source_text) VALUES ('w1', 'b1', '1:1:2', 'v1', 2, 'ٱللَّهِ')"
  );
  await db.query(
    "INSERT INTO qke_pattern_collections (id, slug, title_ar, collection_kind, matching_strategy, pattern_original, review_status) VALUES ('c1', 'pattern-bismillah', 'بسم الله', 'verse_opening', 'prefix', 'بسم الله', 'published')"
  );
  await db.query(
    "INSERT INTO qke_pattern_collection_verses (collection_id, import_batch_id, source_record_key, surah_number, ayah_number, match_excerpt, position) VALUES ('c1', 'b1', '1:1', 1, 1, 'بسم الله', 1)"
  );

  // Unauthenticated /mcp returns 401 with WWW-Authenticate resource_metadata
  const unauthRes = await handleMcpHttpRequest(
    db,
    new Request('https://midad.example/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })
    })
  );
  assert.equal(unauthRes.status, 401);
  assert.match(unauthRes.headers.get('www-authenticate') ?? '', /resource_metadata=/);

  // Create API key (read-only) and Bearer PAT (full admin)
  const readKey = await createApiKey(db, {
    label: 'Readonly Agent',
    ownerUserId: adminId,
    createdByUserId: adminId,
    tokenKind: 'api_key',
    scopes: ['quran:read', 'search:read']
  });
  const adminPat = await createApiKey(db, {
    label: 'Full Admin Agent',
    ownerUserId: adminId,
    createdByUserId: adminId,
    tokenKind: 'bearer_pat',
    scopes: ['quran:read', 'search:read', 'collections:read', 'collections:write', 'collections:admin', 'users:manage', 'mcp:admin', 'audit:read']
  });

  // API key via X-API-Key can read Quran but NOT call mcp_status
  const roPrincipal = await authenticateMcpRequest(
    db,
    new Request('https://midad.example/mcp', { headers: { 'X-API-Key': readKey.secret } })
  );
  assert.ok(roPrincipal);
  assert.equal(roPrincipal.authMethod, 'api_key');

  const deniedCall = await handleJsonRpcMessage(
    db,
    roPrincipal,
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'mcp_status', arguments: {} } },
    'https://midad.example'
  );
  assert.equal(deniedCall.response?.result?.isError, true);

  // Bearer PAT can call Streamable HTTP initialize + tools/call
  const initRes = await handleMcpHttpRequest(
    db,
    new Request('https://midad.example/mcp', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminPat.secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })
    })
  );
  assert.equal(initRes.status, 200);
  assert.ok(initRes.headers.get('mcp-session-id'));

  const adminPrincipal = await authenticateMcpRequest(
    db,
    new Request('https://midad.example/mcp', { headers: { Authorization: `Bearer ${adminPat.secret}` } })
  );
  assert.ok(adminPrincipal);

  // Regression: collection lookup accepts both UUID-like IDs and slugs on PostgreSQL.
  const collectionBySlug = await handleJsonRpcMessage(
    db,
    adminPrincipal,
    { jsonrpc: '2.0', id: 30, method: 'tools/call', params: { name: 'collections_get', arguments: { id: 'pattern-bismillah' } } },
    'https://midad.example'
  );
  assert.equal(collectionBySlug.response?.result?.isError, undefined);
  assert.equal(collectionBySlug.response?.result?.structuredContent?.collection?.slug, 'pattern-bismillah');
  assert.equal(collectionBySlug.response?.result?.structuredContent?.verses?.length, 1);

  const collectionById = await handleJsonRpcMessage(
    db,
    adminPrincipal,
    { jsonrpc: '2.0', id: 31, method: 'tools/call', params: { name: 'collections_get', arguments: { id: 'c1' } } },
    'https://midad.example'
  );
  assert.equal(collectionById.response?.result?.isError, undefined);
  assert.equal(collectionById.response?.result?.structuredContent?.collection?.id, 'c1');

  // Regression: morphology lookup gets verse text from the search projection,
  // matching the canonical PostgreSQL schema where quran_verses has no text_original column.
  const morphology = await handleJsonRpcMessage(
    db,
    adminPrincipal,
    { jsonrpc: '2.0', id: 32, method: 'tools/call', params: { name: 'quran_get_word_analysis', arguments: { surah: 1, ayah: 1, position: 2 } } },
    'https://midad.example'
  );
  assert.equal(morphology.response?.result?.isError, undefined);
  assert.equal(morphology.response?.result?.structuredContent?.found, true);
  assert.equal(morphology.response?.result?.structuredContent?.word?.verse_text, 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ');
  assert.equal(morphology.response?.result?.structuredContent?.word?.verse_text, 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ');
  assert.deepEqual(morphology.response?.result?.structuredContent?.analyses, []);

  // Verify disabling a tool blocks it
  await updateToolPolicy(db, 'quran_list_surahs', { enabled: false }, adminId);
  const disabledCall = await handleJsonRpcMessage(
    db,
    adminPrincipal,
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'quran_list_surahs', arguments: {} } },
    'https://midad.example'
  );
  assert.equal(disabledCall.response?.result?.isError, true);
  await updateToolPolicy(db, 'quran_list_surahs', { enabled: true }, adminId);

  // Verify two-step confirmation for users_create AND no plaintext password stored in confirmation args
  const rawPass = 'SuperSecretUserPass99!';
  const dryCall = await handleJsonRpcMessage(
    db,
    adminPrincipal,
    {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'users_create',
        arguments: { email: 'new@example.com', displayName: 'New Reviewer', password: rawPass, roleKey: 'qke_reviewer' }
      }
    },
    'https://midad.example'
  );
  const structured = dryCall.response?.result?.structuredContent;
  assert.equal(structured?.confirmationRequired, true);
  assert.ok(structured?.confirmationToken);

  const storedRow = await db.query('SELECT args_json FROM qke_mcp_confirmations WHERE id = $1', [structured.confirmationId]);
  assert.ok(!String(storedRow.rows[0]?.args_json ?? '').includes(rawPass));
  assert.ok(String(storedRow.rows[0]?.args_json ?? '').includes('scrypt$'));

  const execCall = await handleJsonRpcMessage(
    db,
    adminPrincipal,
    {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: {
        name: 'users_create',
        arguments: {
          email: 'new@example.com',
          displayName: 'New Reviewer',
          password: rawPass,
          roleKey: 'qke_reviewer',
          confirmationToken: structured.confirmationToken
        }
      }
    },
    'https://midad.example'
  );
  assert.equal(execCall.response?.result?.isError, undefined);
  assert.equal(execCall.response?.result?.structuredContent?.email, 'new@example.com');

  // Audit logs redact password
  const audit = await queryAuditLogs(db, { toolName: 'users_create', limit: 10 });
  assert.ok(audit.total >= 2);
  for (const log of audit.logs) {
    assert.ok(!JSON.stringify(log.input_summary).includes(rawPass));
  }

  // Midad exposes no ChatGPT App UI resources or output templates.
  const resources = await handleJsonRpcMessage(
    db,
    adminPrincipal,
    { jsonrpc: '2.0', id: 6, method: 'resources/list' },
    'https://midad.example'
  );
  assert.ok(!(resources.response?.result?.resources ?? []).some((resource) => String(resource.uri).startsWith('ui://midad/')));
  const removedUi = await handleJsonRpcMessage(
    db,
    adminPrincipal,
    { jsonrpc: '2.0', id: 7, method: 'resources/read', params: { uri: 'ui://midad/quran-reader' } },
    'https://midad.example'
  );
  assert.equal(removedUi.response?.error?.code, -32002);
  const toolList = await handleJsonRpcMessage(
    db,
    adminPrincipal,
    { jsonrpc: '2.0', id: 8, method: 'tools/list' },
    'https://midad.example'
  );
  assert.ok((toolList.response?.result?.tools ?? []).every((tool) => !tool._meta?.['openai/outputTemplate']));

  const bundle = buildDownloadablePluginBundle('https://midad.example');
  assert.equal(bundle.manifest.$schema, 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
  assert.equal(bundle.manifest.extensions['com.openai'].interface.category, 'Research & Knowledge');
  assert.equal(bundle.mcpConfig.mcpServers.midad.type, 'http');
  assert.equal(bundle.skills.length, 6);
  assert.ok(bundle.skills.some((s) => s.path.includes('qul-knowledge-crossref')));
  assert.equal(buildCodexFallbackManifest('https://midad.example').mcp, '../mcp.json');
  assert.equal(buildMarketplaceManifest().plugins[0].name, 'midad-quranic-knowledge-engine');
  assert.match(buildPluginIconSvg(), /<svg /);
  assert.match(buildPluginReadme('https://midad.example'), /https:\/\/midad\.example\/mcp/);
  assert.ok(ALL_MCP_TOOLS.length >= 41);
  for (const name of [
    'knowledge_sources_list',
    'knowledge_claims_list',
    'knowledge_lexicon_search',
    'knowledge_topics_list',
    'knowledge_entities_search',
    'knowledge_chronology_list',
    'knowledge_reports_list'
  ]) assert.ok(ALL_MCP_TOOLS.some((tool) => tool.name === name), `missing ${name}`);

  const toolNames = ALL_MCP_TOOLS.map((tool) => tool.name);
  assert.equal(new Set(toolNames).size, toolNames.length, 'MCP tool names must be unique');
  for (const name of ['db_create_row', 'db_update_row', 'db_delete_record']) {
    assert.equal(toolNames.filter((toolName) => toolName === name).length, 1, `${name} must be registered exactly once`);
  }
  for (const table of ['sources', 'knowledge_claims', 'roots', 'topics', 'entities', 'chronology_claims', 'reports', 'qke_curated_themes']) {
    assert.ok(ADMIN_MUTABLE_TABLES.has(table), `missing mutable table ${table}`);
  }
});

test('OAuth 2.1 full lifecycle: metadata, DCR, PKCE S256, refresh rotation, reuse detection, client_credentials, revoke', async (t) => {
  const { db, dir } = createTempMcpDb();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const adminId = 'admin-oauth';
  await db.query(
    "INSERT INTO qke_users (id, email, display_name, password_hash, status, created_at) VALUES ($1,$2,$3,$4,'active',$5)",
    [adminId, 'oauth@example.com', 'OAuth Admin', await hashPassword('StrongPassword123!'), new Date().toISOString()]
  );
  await db.query('INSERT INTO qke_user_roles (user_id, role_id) VALUES ($1,$2)', [adminId, 'r-admin']);

  // Discovery metadata
  const prm = getProtectedResourceMetadata('https://midad.example');
  assert.equal(prm.resource, 'https://midad.example/mcp');
  const asm = getAuthorizationServerMetadata('https://midad.example');
  assert.deepEqual(asm.code_challenge_methods_supported, ['S256']);

  // Dynamic Client Registration clamps scopes safely
  const dcr = await registerDynamicClient(db, {
    client_name: 'ChatGPT Test',
    redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
    token_endpoint_auth_method: 'none',
    scope: 'quran:read mcp:admin'
  });
  assert.ok(dcr.client_id);
  assert.ok(!dcr.scope.includes('mcp:admin'));

  // PKCE S256 authorization code exchange
  const verifier = crypto.randomBytes(40).toString('base64url');
  const challenge = computePkceS256(verifier);
  const code = await createAuthorizationCode(db, {
    clientId: dcr.client_id,
    userId: adminId,
    redirectUri: 'https://chatgpt.com/connector_platform_oauth_redirect',
    scopes: ['quran:read'],
    codeChallenge: challenge,
    codeChallengeMethod: 'S256'
  });

  const tok = await exchangeAuthorizationCode(db, {
    code,
    redirectUri: 'https://chatgpt.com/connector_platform_oauth_redirect',
    clientId: dcr.client_id,
    codeVerifier: verifier
  });
  assert.ok(tok.access_token.startsWith('midad_at_'));
  assert.ok(tok.refresh_token.startsWith('midad_rt_'));

  // Introspect active
  const activeInfo = await introspectOAuthToken(db, tok.access_token);
  assert.equal(activeInfo.active, true);

  // Rotate refresh token
  const rotated = await refreshOAuthToken(db, {
    refreshToken: tok.refresh_token,
    clientId: dcr.client_id
  });
  assert.notEqual(rotated.refresh_token, tok.refresh_token);

  // Replaying old refresh token fails AND revokes family
  await assert.rejects(() =>
    refreshOAuthToken(db, { refreshToken: tok.refresh_token, clientId: dcr.client_id })
  );
  const afterReplay = await introspectOAuthToken(db, rotated.access_token);
  assert.equal(afterReplay.active, false);

  // Confidential client_credentials + revoke
  const svc = await createOAuthClient(db, {
    clientName: 'CI Agent',
    clientType: 'confidential',
    redirectUris: [],
    grantTypes: ['client_credentials'],
    allowedScopes: ['quran:read', 'mcp:admin']
  });
  const svcTok = await issueClientCredentialsToken(db, {
    clientId: svc.client_id,
    clientSecret: svc.client_secret,
    requestedScope: 'quran:read'
  });
  assert.equal((await introspectOAuthToken(db, svcTok.access_token)).active, true);

  // Confidential client can introspect via RFC 7662 client_id + client_secret
  const introspectRes = await handleOAuthIntrospectRequest(
    db,
    new Request('https://midad.example/oauth/introspect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        token: svcTok.access_token,
        client_id: svc.client_id,
        client_secret: svc.client_secret
      }).toString()
    })
  );
  assert.equal(introspectRes.status, 200);
  const introspectJson = await introspectRes.json();
  assert.equal(introspectJson.active, true);

  await revokeOAuthToken(db, svcTok.access_token);
  assert.equal((await introspectOAuthToken(db, svcTok.access_token)).active, false);
});

test('OAuth consent security warning analyzer & RFC 7591 DCR validation', async (t) => {
  const { db, dir } = createTempMcpDb();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  // Reject unsafe javascript: client_uri in DCR
  await assert.rejects(() =>
    registerDynamicClient(db, {
      client_name: 'Unsafe Client',
      redirect_uris: ['https://example.com/cb'],
      client_uri: 'javascript:alert(1)'
    })
  );

  // Register confidential DCR client requesting clamped admin scope + safe scopes
  const dcrConf = await registerDynamicClient(db, {
    client_name: 'Local Sandbox DCR',
    redirect_uris: ['http://localhost:8080/callback'],
    token_endpoint_auth_method: 'client_secret_post',
    grant_types: ['authorization_code', 'refresh_token', 'client_credentials'],
    response_types: ['code'],
    client_uri: 'https://sandbox.example',
    scope: 'quran:read search:read mcp:admin'
  });
  assert.ok(dcrConf.client_secret?.startsWith('midad_cs_'));
  assert.deepEqual(dcrConf.clamped_scopes, ['mcp:admin']);

  const dcrRecord = await getOAuthClient(db, dcrConf.client_id);
  assert.ok(dcrRecord);

  // Analyze consent for DCR + localhost redirect + clamped scope
  const dcrAnalysis = analyzeOAuthConsentRequest({
    client: dcrRecord,
    userPermissions: ['qke.mcp.manage'],
    requestedScopeString: 'quran:read search:read mcp:admin',
    redirectUri: 'http://localhost:8080/callback'
  });
  const dcrCodes = dcrAnalysis.warnings.map((w) => w.code);
  assert.ok(dcrCodes.includes('unverified_dcr'));
  assert.ok(dcrCodes.includes('non_https_redirect'));
  assert.ok(dcrCodes.includes('scope_clamped'));

  // Analyze consent for Admin-registered client with elevated admin scopes
  const adminClient = await createOAuthClient(db, {
    clientName: 'Admin Ops Client',
    clientType: 'public',
    redirectUris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
    allowedScopes: ['quran:read', 'users:manage', 'mcp:admin'],
    registrationSource: 'admin'
  });
  const adminRecord = await getOAuthClient(db, adminClient.client_id);
  assert.ok(adminRecord);

  const adminAnalysis = analyzeOAuthConsentRequest({
    client: adminRecord,
    userPermissions: ['qke.users.manage', 'qke.mcp.manage'],
    requestedScopeString: 'quran:read users:manage mcp:admin',
    redirectUri: 'https://chatgpt.com/connector_platform_oauth_redirect'
  });
  assert.ok(adminAnalysis.warnings.some((w) => w.code === 'elevated_scopes' && w.severity === 'high'));
  assert.equal(adminAnalysis.availableScopes.find((s) => s.scope === 'mcp:admin')?.elevated, true);
  assert.equal(adminAnalysis.availableScopes.find((s) => s.scope === 'quran:read')?.elevated, false);
});

test('QUL knowledge MCP tools and Uthmani QUL verse context work end-to-end', async (t) => {
  const { db, dir } = createTempMcpDb();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const adminId = 'admin-qul';
  await db.query(
    "INSERT INTO qke_users (id, email, display_name, password_hash, status, created_at) VALUES ($1,$2,$3,$4,'active',$5)",
    [adminId, 'qul@example.com', 'QUL Reader', await hashPassword('StrongPassword123!'), new Date().toISOString()]
  );
  await db.query('INSERT INTO qke_user_roles (user_id, role_id) VALUES ($1,$2)', [adminId, 'r-admin']);

  await db.query(
    'CREATE TABLE qke_qul_datasets (dataset_key TEXT PRIMARY KEY, resource_path TEXT NOT NULL, source_url TEXT NOT NULL DEFAULT \'\', license_label TEXT NOT NULL DEFAULT \'MIT\', license_url TEXT, license_status TEXT NOT NULL DEFAULT \'approved\', imported INTEGER NOT NULL DEFAULT 1, record_count INTEGER NOT NULL DEFAULT 0, source_sha256 TEXT NOT NULL DEFAULT \'abc\', metadata TEXT NOT NULL DEFAULT \'{}\', imported_at TEXT)'
  );
  await db.query(
    'CREATE TABLE qke_qul_records (id INTEGER PRIMARY KEY AUTOINCREMENT, dataset_key TEXT NOT NULL, record_kind TEXT NOT NULL, record_key TEXT NOT NULL, surah_number INTEGER, ayah_number INTEGER, word_position INTEGER, text_original TEXT, text_search TEXT, payload TEXT NOT NULL DEFAULT \'{}\')'
  );
  await db.query(
    'CREATE TABLE qke_mushaf_display_verses (surah_number INTEGER NOT NULL, ayah_number INTEGER NOT NULL, text_uthmani TEXT, PRIMARY KEY(surah_number, ayah_number))'
  );
  await db.query(
    'CREATE TABLE qke_topics (id TEXT PRIMARY KEY, topic_id INTEGER, name_en TEXT NOT NULL, name_ar TEXT, parent_id INTEGER, thematic_parent_id INTEGER, ontology_parent_id INTEGER, description_clean TEXT, wiki_link TEXT, is_thematic INTEGER NOT NULL DEFAULT 0, is_ontology INTEGER NOT NULL DEFAULT 0, ayahs_json TEXT NOT NULL DEFAULT \'[]\', related_topics_json TEXT NOT NULL DEFAULT \'[]\', source_dataset_key TEXT, status TEXT NOT NULL DEFAULT \'published\')'
  );
  await db.query(
    'CREATE TABLE qke_similar_ayahs (id TEXT PRIMARY KEY, verse_key TEXT NOT NULL, surah_number INTEGER NOT NULL, ayah_number INTEGER NOT NULL, matched_ayah_key TEXT NOT NULL, matched_surah_number INTEGER NOT NULL, matched_ayah_number INTEGER NOT NULL, matched_words_count INTEGER NOT NULL DEFAULT 0, coverage INTEGER NOT NULL DEFAULT 0, score INTEGER NOT NULL DEFAULT 0, source_dataset_key TEXT, status TEXT NOT NULL DEFAULT \'published\')'
  );
  await db.query(
    'CREATE TABLE qke_mutashabihat_phrases (id TEXT PRIMARY KEY, phrase_key TEXT NOT NULL, source_verse_key TEXT NOT NULL, word_from INTEGER NOT NULL DEFAULT 1, word_to INTEGER NOT NULL DEFAULT 1, surahs_count INTEGER NOT NULL DEFAULT 1, ayahs_count INTEGER NOT NULL DEFAULT 1, occurrences_count INTEGER NOT NULL DEFAULT 1, ayah_ranges_json TEXT NOT NULL DEFAULT \'{}\', label_ar TEXT, source_dataset_key TEXT, status TEXT NOT NULL DEFAULT \'published\')'
  );
  await db.query(
    'CREATE TABLE qke_quran_divisions (id TEXT PRIMARY KEY, division_type TEXT NOT NULL, division_number INTEGER NOT NULL, surah_ruku_number INTEGER, sajdah_type TEXT, verses_count INTEGER NOT NULL DEFAULT 0, first_verse_key TEXT NOT NULL, last_verse_key TEXT NOT NULL, verse_mapping_json TEXT NOT NULL DEFAULT \'{}\', source_dataset_key TEXT)'
  );

  await db.query(
    "INSERT INTO qke_qul_datasets (dataset_key, resource_path, license_status, imported, record_count) VALUES ('ds-uthmani', 'quran-script/uthmani-ayah-by-ayah/uthmani.json.zip', 'approved', 1, 1)"
  );
  await db.query(
    "INSERT INTO qke_qul_records (dataset_key, record_kind, record_key, surah_number, ayah_number, text_original) VALUES ('ds-uthmani', 'verse_text', '2:255', 2, 255, 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ')"
  );
  await db.query(
    "INSERT INTO qke_topics (id, topic_id, name_en, name_ar, is_thematic, is_ontology, ayahs_json, status) VALUES ('t1', 101, 'Throne Verse', 'آية الكرسي', 1, 0, '[\"2:255\"]', 'published')"
  );
  await db.query(
    "INSERT INTO qke_similar_ayahs (id, verse_key, surah_number, ayah_number, matched_ayah_key, matched_surah_number, matched_ayah_number, matched_words_count, coverage, score, status) VALUES ('s1', '2:255', 2, 255, '3:2', 3, 2, 6, 80, 92, 'published')"
  );
  await db.query(
    "INSERT INTO qke_mutashabihat_phrases (id, phrase_key, source_verse_key, word_from, word_to, surahs_count, ayahs_count, occurrences_count, ayah_ranges_json, label_ar, status) VALUES ('m1', 'p2:255', '2:255', 1, 4, 2, 2, 2, '{\"2:255\":[[1,4]],\"3:2\":[[1,4]]}', 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ', 'published')"
  );
  await db.query(
    "INSERT INTO qke_quran_divisions (id, division_type, division_number, verses_count, first_verse_key, last_verse_key, verse_mapping_json) VALUES ('d1', 'juz', 3, 126, '2:253', '3:92', '{\"2\":\"253-286\"}')"
  );

  const pat = await createApiKey(db, {
    label: 'Knowledge Agent',
    ownerUserId: adminId,
    createdByUserId: adminId,
    tokenKind: 'bearer_pat',
    scopes: ['quran:read', 'search:read']
  });
  const principal = await authenticateMcpRequest(
    db,
    new Request('https://midad.example/mcp', { headers: { Authorization: `Bearer ${pat.secret}` } })
  );
  assert.ok(principal);

  const ayahRes = await handleJsonRpcMessage(
    db,
    principal,
    { jsonrpc: '2.0', id: 100, method: 'tools/call', params: { name: 'quran_get_ayah', arguments: { surah: 2, startAyah: 255 } } },
    'https://midad.example'
  );
  assert.equal(ayahRes.response?.result?.structuredContent?.textSource, 'qul_uthmani');
  assert.equal(ayahRes.response?.result?.structuredContent?.verses?.length, 1);

  const topicsRes = await handleJsonRpcMessage(
    db,
    principal,
    { jsonrpc: '2.0', id: 101, method: 'tools/call', params: { name: 'knowledge_search_topics', arguments: { surah: 2, ayah: 255 } } },
    'https://midad.example'
  );
  assert.equal(topicsRes.response?.result?.structuredContent?.count, 1);

  const mutRes = await handleJsonRpcMessage(
    db,
    principal,
    { jsonrpc: '2.0', id: 102, method: 'tools/call', params: { name: 'knowledge_lookup_mutashabihat', arguments: { surah: 2, ayah: 255 } } },
    'https://midad.example'
  );
  assert.equal(mutRes.response?.result?.structuredContent?.count, 1);

  const simRes = await handleJsonRpcMessage(
    db,
    principal,
    { jsonrpc: '2.0', id: 103, method: 'tools/call', params: { name: 'knowledge_find_similar_ayahs', arguments: { surah: 2, ayah: 255 } } },
    'https://midad.example'
  );
  assert.equal(simRes.response?.result?.structuredContent?.count, 1);

  const divRes = await handleJsonRpcMessage(
    db,
    principal,
    { jsonrpc: '2.0', id: 104, method: 'tools/call', params: { name: 'knowledge_get_divisions', arguments: { type: 'juz', surah: 2 } } },
    'https://midad.example'
  );
  assert.equal(divRes.response?.result?.structuredContent?.count, 1);

  const ctxRes = await handleJsonRpcMessage(
    db,
    principal,
    { jsonrpc: '2.0', id: 105, method: 'tools/call', params: { name: 'quran_get_verse_context', arguments: { surah: 2, ayah: 255 } } },
    'https://midad.example'
  );
  const ctxData = ctxRes.response?.result?.structuredContent;
  assert.equal(ctxData?.topics?.length, 1);
  assert.equal(ctxData?.mutashabihat?.length, 1);
  assert.equal(ctxData?.similarAyahs?.length, 1);
  assert.deepEqual(ctxData?.divisions?.juz, [3]);
});

test('MCP guarded CRUD supports project-curated theme records with two-step confirmation', async (t) => {
  const { db, dir } = createTempMcpDb();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const adminId = 'admin-db-crud';
  await db.query(
    "INSERT INTO qke_users (id, email, display_name, password_hash, status, created_at) VALUES ($1,$2,$3,$4,'active',$5)",
    [adminId, 'db-crud@example.com', 'DB CRUD Admin', await hashPassword('StrongPassword123!'), new Date().toISOString()]
  );
  await db.query('INSERT INTO qke_user_roles (user_id, role_id) VALUES ($1,$2)', [adminId, 'r-admin']);
  await db.query(`
    CREATE TABLE qke_curated_themes (
      id TEXT PRIMARY KEY,
      theme_text TEXT NOT NULL,
      surah_number INTEGER NOT NULL,
      ayah_from INTEGER NOT NULL,
      ayah_to INTEGER NOT NULL,
      keywords TEXT NOT NULL DEFAULT '',
      total_ayahs INTEGER NOT NULL DEFAULT 1,
      notes TEXT,
      source_dataset_key TEXT,
      status TEXT NOT NULL DEFAULT 'draft',
      created_at TEXT,
      updated_at TEXT
    )
  `);

  const key = await createApiKey(db, {
    label: 'DB CRUD Admin',
    ownerUserId: adminId,
    createdByUserId: adminId,
    tokenKind: 'bearer_pat',
    scopes: ['db:admin']
  });
  const principal = await authenticateMcpRequest(
    db,
    new Request('https://midad.example/mcp', { headers: { Authorization: `Bearer ${key.secret}` } })
  );
  assert.ok(principal);

  let requestId = 500;
  async function confirmedCall(name, args) {
    const dry = await handleJsonRpcMessage(
      db,
      principal,
      { jsonrpc: '2.0', id: requestId++, method: 'tools/call', params: { name, arguments: args } },
      'https://midad.example'
    );
    const preview = dry.response?.result?.structuredContent;
    assert.equal(preview?.confirmationRequired, true, `${name} must require confirmation`);
    assert.ok(preview?.confirmationToken);
    const executed = await handleJsonRpcMessage(
      db,
      principal,
      {
        jsonrpc: '2.0',
        id: requestId++,
        method: 'tools/call',
        params: { name, arguments: { ...args, confirmationToken: preview.confirmationToken } }
      },
      'https://midad.example'
    );
    assert.equal(executed.response?.result?.isError, undefined, executed.response?.result?.content?.[0]?.text);
    return executed.response?.result?.structuredContent;
  }

  const created = await confirmedCall('db_create_row', {
    table: 'qke_curated_themes',
    values: { id: 'theme-1', theme_text: 'التوحيد', surah_number: 1, ayah_from: 1, ayah_to: 7, status: 'draft' }
  });
  assert.equal(created?.created?.row?.id, 'theme-1');

  const updated = await confirmedCall('db_update_row', {
    table: 'qke_curated_themes',
    primaryKey: { id: 'theme-1' },
    values: { theme_text: 'توحيد الله' }
  });
  assert.equal(updated?.updated?.row?.theme_text, 'توحيد الله');

  const deleted = await confirmedCall('db_delete_record', {
    table: 'qke_curated_themes',
    primaryKey: { id: 'theme-1' }
  });
  assert.equal(deleted?.deleted?.deletedCount, 1);
  const remaining = await db.query("SELECT COUNT(*) AS c FROM qke_curated_themes");
  assert.equal(Number(remaining.rows[0]?.c ?? 0), 0);
});


test('MCP confirmation tokens are claimed atomically under concurrent requests', async (t) => {
  const { db, dir } = createTempMcpDb();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const token = 'midad_cfm_concurrent-single-use-test';
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  await db.query(
    `INSERT INTO qke_mcp_confirmations
     (id, token_sha256, actor_user_id, actor_label, client_name, tool_name, args_json, preview_json, status, expires_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9, $10)`,
    ['cfm-concurrent', hashSecret(token), 'admin-1', 'Admin', 'Test client', 'users_create', '{}', '{"summary":"test"}', expiresAt, now]
  );

  const attempts = await Promise.all([
    consumeConfirmationToken(db, token, 'users_create', 'admin-1'),
    consumeConfirmationToken(db, token, 'users_create', 'admin-1')
  ]);

  assert.equal(attempts.filter((attempt) => attempt.ok).length, 1);
  assert.equal(attempts.filter((attempt) => !attempt.ok).length, 1);
  const stored = await db.query('SELECT status, result_json FROM qke_mcp_confirmations WHERE id = $1', ['cfm-concurrent']);
  assert.equal(stored.rows[0]?.status, 'executed');
  assert.equal(stored.rows[0]?.result_json, '{}');

  await db.query(
    `INSERT INTO qke_mcp_confirmations
     (id, token_sha256, actor_user_id, actor_label, client_name, tool_name, args_json, preview_json, status, expires_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9, $10)`,
    ['cfm-admin-concurrent', hashSecret('admin-approval-token'), 'admin-1', 'Admin', 'Admin UI', 'users_create', '{}', '{"summary":"admin test"}', expiresAt, now]
  );
  const approvals = await Promise.all([
    claimConfirmationById(db, 'cfm-admin-concurrent', 'admin-1').then(() => true, () => false),
    claimConfirmationById(db, 'cfm-admin-concurrent', 'admin-1').then(() => true, () => false)
  ]);
  assert.equal(approvals.filter(Boolean).length, 1);
  assert.equal(approvals.filter((approved) => !approved).length, 1);
});


test('MCP HTTP rejects untrusted browser origins and supports an explicit origin allowlist', async (t) => {
  const { db, dir } = createTempMcpDb();
  const previous = process.env.QKE_MCP_ALLOWED_ORIGINS;
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    if (previous === undefined) delete process.env.QKE_MCP_ALLOWED_ORIGINS;
    else process.env.QKE_MCP_ALLOWED_ORIGINS = previous;
  });

  process.env.QKE_MCP_ALLOWED_ORIGINS = 'https://chatgpt.com, https://claude.ai';

  const blocked = await handleMcpHttpRequest(
    db,
    new Request('https://midad.example/mcp', {
      method: 'OPTIONS',
      headers: { Origin: 'https://attacker.example' }
    })
  );
  assert.equal(blocked.status, 403);
  assert.equal(blocked.headers.get('access-control-allow-origin'), null);

  const allowedPreflight = await handleMcpHttpRequest(
    db,
    new Request('https://midad.example/mcp', {
      method: 'OPTIONS',
      headers: { Origin: 'https://chatgpt.com' }
    })
  );
  assert.equal(allowedPreflight.status, 204);
  assert.equal(allowedPreflight.headers.get('access-control-allow-origin'), 'https://chatgpt.com');

  const sameOrigin = await handleMcpHttpRequest(
    db,
    new Request('https://midad.example/mcp', {
      method: 'POST',
      headers: {
        Origin: 'https://midad.example',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })
    })
  );
  assert.equal(sameOrigin.status, 401);
  assert.equal(sameOrigin.headers.get('access-control-allow-origin'), 'https://midad.example');

  const opaqueOrigin = await handleMcpHttpRequest(
    db,
    new Request('https://midad.example/mcp', {
      method: 'OPTIONS',
      headers: { Origin: 'null' }
    })
  );
  assert.equal(opaqueOrigin.status, 403);

  const pathOrigin = await handleMcpHttpRequest(
    db,
    new Request('https://midad.example/mcp', {
      method: 'OPTIONS',
      headers: { Origin: 'https://chatgpt.com/untrusted-path' }
    })
  );
  assert.equal(pathOrigin.status, 403);

  const oauthOrigin = await handleOAuthIntrospectRequest(
    db,
    new Request('https://midad.example/oauth/introspect', {
      method: 'POST',
      headers: {
        Origin: 'https://attacker.example',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ token: 'irrelevant' })
    })
  );
  assert.equal(oauthOrigin.status, 403);

  const previousLimit = process.env.QKE_MCP_MAX_BODY_BYTES;
  t.after(() => {
    if (previousLimit === undefined) delete process.env.QKE_MCP_MAX_BODY_BYTES;
    else process.env.QKE_MCP_MAX_BODY_BYTES = previousLimit;
  });
  process.env.QKE_MCP_MAX_BODY_BYTES = '1024';
  const userId = 'mcp-body-limit-user';
  await db.query(
    "INSERT INTO qke_users (id, email, display_name, password_hash, status, created_at) VALUES ($1,$2,$3,$4,'active',$5)",
    [userId, 'body-limit@example.com', 'Body Limit User', await hashPassword('StrongPassword123!'), new Date().toISOString()]
  );
  await db.query('INSERT INTO qke_user_roles (user_id, role_id) VALUES ($1,$2)', [userId, 'r-admin']);
  const bodyLimitKey = await createApiKey(db, {
    label: 'Body limit test',
    ownerUserId: userId,
    createdByUserId: userId,
    tokenKind: 'bearer_pat',
    scopes: ['quran:read']
  });
  const oversized = await handleMcpHttpRequest(
    db,
    new Request('https://midad.example/mcp', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bodyLimitKey.secret}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ padding: 'x'.repeat(2048) })
    })
  );
  assert.equal(oversized.status, 413);
});

test('MCP word search matches complete indexed tokens only', async () => {
  const tool = ALL_MCP_TOOLS.find((item) => item.name === 'search_words');
  assert.ok(tool);
  const queries = [];
  const result = await tool.execute({ q: 'رب', limit: 10 }, {
    db: {
      driver: 'sqlite',
      query: async (sql, values = []) => {
        queries.push({ sql, values });
        if (sql.includes('COUNT(*)')) return { rows: [{ c: 1 }], rowCount: 1 };
        return { rows: [{ surah_number: 2, ayah_number: 3, word_position: 4, text_original: 'رَبِّ', normalized_text: 'رب' }], rowCount: 1 };
      }
    },
    principal: { userId: 'test', displayName: 'Test' },
    publicBaseUrl: 'https://midad.example',
    policy: {}
  });
  assert.match(queries[0].sql, /normalized_text = \$1/);
  assert.doesNotMatch(queries[0].sql, /LIKE/);
  assert.deepEqual(queries[0].values, ['رب']);
  assert.equal(result.data.total, 1);
});

test('MCP registry exposes all guarded Quranic theme write tools', () => {
  const names = ALL_MCP_TOOLS.map((tool) => tool.name);
  const themeWrites = names.filter((name) => name.startsWith('quran_') && (
    name.includes('theme') || name.includes('relation') || name.includes('assignment')
  )).filter((name) => {
    const tool = ALL_MCP_TOOLS.find((item) => item.name === name);
    return tool && tool.readOnly === false;
  });
  assert.equal(themeWrites.length, 20);
  for (const name of themeWrites) {
    const tool = ALL_MCP_TOOLS.find((item) => item.name === name);
    assert.equal(tool.defaultRequiresConfirmation, true, name);
    assert.ok(['themes:write', 'themes:review', 'themes:admin'].includes(tool.requiredScope), name);
  }
});

test('knowledge topic listing reads the existing SQLite QUL topic projection', async () => {
  const tool = ALL_MCP_TOOLS.find((item) => item.name === 'knowledge_topics_list');
  assert.ok(tool);
  const queries = [];
  const result = await tool.execute({ search: 'رحمة', status: 'active', page: 2, pageSize: 5 }, {
    db: {
      driver: 'sqlite',
      query: async (sql, values = []) => {
        queries.push({ sql, values });
        if (sql.includes('COUNT(*)')) return { rows: [{ total: 12 }], rowCount: 1 };
        return { rows: [{ id: 'topic-1', slug: '17', name_ar: 'الرحمة', status: 'active' }], rowCount: 1 };
      }
    },
    principal: { userId: 'test', displayName: 'Test' },
    publicBaseUrl: 'https://midad.example',
    policy: {}
  });
  assert.match(queries[0].sql, /FROM qke_topics/);
  assert.doesNotMatch(queries[0].sql, /FROM topics/);
  assert.deepEqual(queries[0].values, ['%رحمة%', 'published']);
  assert.match(queries[1].sql, /thematic_parent_id/);
  assert.deepEqual(queries[1].values, ['%رحمة%', 'published', 5, 5]);
  assert.equal(result.data.total, 12);
});
