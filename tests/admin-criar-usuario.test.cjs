const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script src="(js\/[^\"]+)"/g)].map(match => match[1]);
const base = 'https://hlfjcpgrxiktgctozilk.supabase.co';
const endpoint = base + '/functions/v1/admin-criar-usuario';
const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const clienteId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const now = 1800000000000;
const jwt = exp => Buffer.from('{}').toString('base64url') + '.'
  + Buffer.from(JSON.stringify({ exp, sub: 'operador', role: 'authenticated' })).toString('base64url') + '.signature';
const response = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
const flush = () => new Promise(setImmediate);

function setup() {
  const requests = [], alerts = [], authTokens = [], nodes = new Map(), storage = new Map();
  const token = jwt(now / 1000 + 3600);
  const refreshed = jwt(now / 1000 + 7200);
  let edgeReply = body => response({ user_id: userId, tipo: body.tipo }, 201);
  let refreshReply = () => response({ access_token: refreshed, refresh_token: 'refresh-novo' });
  function element(id) {
    if (!nodes.has(id)) nodes.set(id, {
      value: '', checked: false, disabled: false, style: {}, innerHTML: '', textContent: '',
      classList: { add() {}, remove() {}, contains() { return false; } },
      addEventListener() {},
    });
    return nodes.get(id);
  }
  class Clock extends Date { static now() { return now; } }
  const context = vm.createContext({
    console, Date: Clock, atob, crypto: { randomUUID },
    setInterval: () => 1, clearInterval() {}, setTimeout: () => 1, clearTimeout() {},
    alert: message => alerts.push(message), confirm: () => true,
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: key => storage.delete(key),
    },
    document: { getElementById: element, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} },
    supabase: { createClient: () => ({
      realtime: { setAuth: async value => authTokens.push(value) },
      removeChannel: async () => 'ok',
    }) },
    fetch: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : undefined;
      requests.push({ url, options, body });
      if (url === endpoint) return edgeReply(body);
      if (url.includes('/auth/v1/token?grant_type=refresh_token')) return refreshReply();
      if (url.endsWith('/auth/v1/recover')) return response({});
      if (url.includes('/rest/v1/')) return response([]);
      throw new Error('Requisição inesperada: ' + url);
    },
  });
  const run = source => vm.runInContext(source, context);
  scripts.forEach(file => vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file }));
  run('_erpTok = ' + JSON.stringify(token) + '; _erpRefresh = "refresh-atual"; _erpPerfil = {id:"operador", acesso_total:true};');
  return {
    requests, alerts, authTokens, element, token, refreshed, run,
    edge: fn => { edgeReply = fn; }, refresh: fn => { refreshReply = fn; },
  };
}

const flows = [
  {
    tipo: 'funcionario', invoke: '_criarUsuarioErp()', error: 'mue-erro', button: 'mue-btn-salvar',
    fill(app) {
      app.element('mue-nome').value = 'Ana Teste'; app.element('mue-email').value = 'ana@example.test';
      app.element('mue-senha').value = 'SenhaTeste123!'; app.element('mue-perm-estoque').checked = true;
    },
    expected: { tipo: 'funcionario', nome: 'Ana Teste', email: 'ana@example.test', senha_inicial: 'SenhaTeste123!', acesso_total: false, permissoes: { estoque: true } },
  },
  {
    tipo: 'tecnico', invoke: 'erpTecCriar()', error: 'tec-form-erro', button: 'tec-btn-criar',
    fill(app) {
      app.element('tec-nome').value = 'Beto Teste'; app.element('tec-email').value = 'beto@example.test';
      app.element('tec-senha').value = 'SenhaTeste123!'; app.element('tec-tel').value = '(11) 99999-0000';
      app.element('tec-mat').value = 't123';
    },
    expected: { tipo: 'tecnico', nome: 'Beto Teste', email: 'beto@example.test', senha_inicial: 'SenhaTeste123!', telefone: '(11) 99999-0000', matricula: 'T123' },
  },
  {
    tipo: 'adicional_cliente', invoke: 'adicionarUsuarioCliente()', error: 'muc-erro', button: 'muc-btn-salvar',
    fill(app) {
      app.run('_clienteAtualId = ' + JSON.stringify(clienteId));
      app.element('muc-nome').value = 'Caio Teste'; app.element('muc-email').value = 'caio@example.test';
      app.element('muc-perm-chamados').checked = true;
    },
    expected: { tipo: 'adicional_cliente', nome: 'Caio Teste', email: 'caio@example.test', cliente_id: clienteId, acesso_total: false, permissoes: { chamados: true } },
  },
];

function edgeRequests(app) { return app.requests.filter(request => request.url === endpoint); }
function assertNoDuplicateWrites(app) {
  const writes = app.requests.filter(request => request.options.method && request.options.method !== 'GET'
    && /\/rest\/v1\/(profiles|tecnicos|cliente_usuarios)(?:\?|$)/.test(request.url));
  assert.deepEqual(writes, [], 'perfil e vínculos devem ser gravados somente pela função');
}

for (const flow of flows) {
  test(flow.tipo + ': contrato, JWT do operador, sem gravações duplicadas', async () => {
    const app = setup(); flow.fill(app); await app.run(flow.invoke);
    const calls = edgeRequests(app); assert.equal(calls.length, 1);
    const { options, body } = calls[0];
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.Authorization, 'Bearer ' + app.token);
    assert.equal(options.headers.apikey, app.run('SKEY'));
    assert.equal(options.headers['Content-Type'], 'application/json');
    const expected = { ...flow.expected };
    if (flow.tipo === 'adicional_cliente') {
      assert.ok(body.senha_inicial.length >= 8 && body.senha_inicial.length <= 128);
      expected.senha_inicial = body.senha_inicial;
    }
    assert.deepEqual(body, expected); assertNoDuplicateWrites(app);
    assert.equal(app.run('_erpTok'), app.token, 'não trocar a sessão pela conta criada');
    assert.equal(app.run('_erpPerfil.id'), 'operador');
    assert.equal(app.element(flow.button).disabled, false);
    const recover = app.requests.filter(request => request.url.endsWith('/auth/v1/recover'));
    assert.equal(recover.length, flow.tipo === 'adicional_cliente' ? 1 : 0);
    if (recover.length) assert.equal(recover[0].body.email, flow.expected.email);
  });

  test(flow.tipo + ': renova JWT antes de criar a conta', async () => {
    const app = setup(); flow.fill(app);
    app.run('_erpTok = ' + JSON.stringify(jwt(now / 1000 - 10)));
    await app.run(flow.invoke);
    assert.ok(app.requests[0].url.includes('grant_type=refresh_token'));
    assert.deepEqual(app.requests[0].body, { refresh_token: 'refresh-atual' });
    assert.equal(edgeRequests(app)[0].options.headers.Authorization, 'Bearer ' + app.refreshed);
    assert.equal(app.run('_erpTok'), app.refreshed);
    assert.deepEqual(app.authTokens, [app.refreshed], 'preservar a atualização do Realtime');
    assertNoDuplicateWrites(app);
  });

  for (const [status, message] of [
    [400, 'Senha inicial deve ter entre 8 e 128 caracteres.'],
    [401, 'JWT de usuário inválido ou expirado.'],
    [403, 'Acesso permitido somente a funcionário aprovado.'],
    [409, 'Não foi possível criar a conta. Verifique se o e-mail já está cadastrado e se a senha atende às regras do Auth.'],
    [500, 'Cadastro cancelado, mas a limpeza não foi concluída. Contate o administrador para reconciliação.'],
    [503, 'Não foi possível verificar o funcionário. Confira a RPC sou_funcionario.'],
  ]) {
    test(flow.tipo + ': exibe o erro ' + status + ' da função', async () => {
      const app = setup(); flow.fill(app); app.edge(() => response({ error: message }, status));
      await app.run(flow.invoke);
      assert.equal(app.element(flow.error).textContent, message);
      assert.equal(app.element(flow.error).style.display, 'block');
      assert.equal(app.element(flow.button).disabled, false);
      assert.equal(edgeRequests(app).length, 1, 'não repetir automaticamente a criação');
      assert.equal(app.requests.length, 1, 'não gravar dados nem enviar recuperação após erro');
      assert.equal(app.alerts.length, 0);
    });
  }

  test(flow.tipo + ': bloqueia cadastro sem sessão', async () => {
    const app = setup(); flow.fill(app); app.run('_erpTok = null; _erpRefresh = null; _erpPerfil = null;');
    await app.run(flow.invoke);
    assert.equal(app.requests.length, 0); assert.match(app.element(flow.error).textContent, /Sessão expirada/);
    assert.equal(app.element(flow.button).disabled, false);
  });

  test(flow.tipo + ': refresh rejeitado impede chamada à função', async () => {
    const app = setup(); flow.fill(app); app.run('_erpTok = ' + JSON.stringify(jwt(now / 1000 - 10)));
    app.refresh(() => response({ error: 'invalid_grant' }, 400)); await app.run(flow.invoke);
    assert.equal(edgeRequests(app).length, 0); assert.equal(app.run('_erpTok'), null);
    assert.match(app.element(flow.error).textContent, /Faça login novamente/);
  });
}

for (const flow of [flows[0], flows[2]]) {
  test(flow.tipo + ': acesso total envia permissões vazias', async () => {
    const app = setup(); flow.fill(app);
    app.element(flow.tipo === 'funcionario' ? 'mue-acesso-total' : 'muc-acesso-total').checked = true;
    await app.run(flow.invoke);
    assert.equal(edgeRequests(app)[0].body.acesso_total, true);
    assert.deepEqual(edgeRequests(app)[0].body.permissoes, {});
  });
}

test('funcionário e técnico validam os limites de senha antes de enviar', async () => {
  for (const flow of flows.slice(0, 2)) {
    for (const length of [7, 129]) {
      const app = setup(); flow.fill(app);
      app.element(flow.tipo === 'funcionario' ? 'mue-senha' : 'tec-senha').value = 'x'.repeat(length);
      await app.run(flow.invoke);
      assert.equal(app.requests.length, 0); assert.match(app.element(flow.error).textContent, /8 e 128/);
    }
  }
});

test('falha de rede usa mensagem em português e não repete o POST', async () => {
  const app = setup(); flows[0].fill(app); app.edge(() => { throw new TypeError('Failed to fetch'); });
  await app.run(flows[0].invoke);
  assert.match(app.element(flows[0].error).textContent, /Verifique sua conexão/);
  assert.equal(edgeRequests(app).length, 1); assert.equal(app.element(flows[0].button).disabled, false);
});

test('resposta sem confirmação não é tratada como sucesso', async () => {
  const app = setup(); flows[2].fill(app); app.edge(() => response({}, 201));
  await app.run(flows[2].invoke);
  assert.match(app.element(flows[2].error).textContent, /não confirmou/);
  assert.equal(app.requests.length, 1); assert.equal(app.alerts.length, 0);
});

test('resposta não JSON de erro tem mensagem em português', async () => {
  const app = setup(); flows[1].fill(app);
  app.edge(() => ({ ok: false, status: 502, json: async () => { throw new SyntaxError('Unexpected token'); } }));
  await app.run(flows[1].invoke);
  assert.match(app.element(flows[1].error).textContent, /Não foi possível criar a conta/);
  assert.equal(app.requests.length, 1);
});

test('renovação concorrente é compartilhada pelos cadastros', async () => {
  const app = setup(); flows[0].fill(app); flows[1].fill(app);
  app.run('_erpTok = ' + JSON.stringify(jwt(now / 1000 - 10)));
  let release; app.refresh(async () => { await new Promise(resolve => { release = resolve; }); return response({ access_token: app.refreshed, refresh_token: 'novo' }); });
  const first = app.run(flows[0].invoke), second = app.run(flows[1].invoke);
  await flush(); release(); await Promise.all([first, second]);
  assert.equal(app.requests.filter(request => request.url.includes('grant_type=refresh_token')).length, 1);
  assert.equal(edgeRequests(app).length, 2);
  assert.ok(edgeRequests(app).every(request => request.options.headers.Authorization === 'Bearer ' + app.refreshed));
});

test('logout durante renovação impede criar conta com resposta atrasada', async () => {
  const app = setup(); flows[0].fill(app);
  app.run('_erpTok = ' + JSON.stringify(jwt(now / 1000 - 10)));
  let release; app.refresh(async () => { await new Promise(resolve => { release = resolve; }); return response({ access_token: app.refreshed, refresh_token: 'novo' }); });
  const pending = app.run(flows[0].invoke); await flush(); app.run('erpLogout()'); release(); await pending;
  assert.equal(edgeRequests(app).length, 0); assert.equal(app.run('_erpTok'), null);
});

test('edição dos três cadastros mantém PATCH sem recriar conta nem mudar vínculos', async () => {
  const cases = [
    [flows[0], '_atualizarUsuarioErp("existente")', 'profiles'],
    [flows[1], 'erpTecSalvarEdicao()', 'tecnicos'],
    [flows[2], '_atualizarUsuarioCliente("existente")', 'cliente_usuarios'],
  ];
  for (const [flow, invoke, table] of cases) {
    const app = setup(); flow.fill(app); app.element('mue-senha').value = '';
    app.element('tec-edit-id').value = 'existente'; app.element('tec-edit-nome').value = 'Nome editado';
    await app.run(invoke);
    assert.equal(edgeRequests(app).length, 0);
    const writes = app.requests.filter(request => request.options.method === 'PATCH');
    assert.equal(writes.length, 1); assert.ok(writes[0].url.includes('/rest/v1/' + table + '?'));
    assert.equal('user_id' in writes[0].body, false); assert.equal('role' in writes[0].body, false);
  }
});

test('nenhum script do ERP chama signup público', () => {
  for (const file of scripts) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    assert.doesNotMatch(source, /\/auth\/v1\/signup|\.signUp\s*\(/i, file);
  }
});
