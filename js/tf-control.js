/* ═══════════════════════════════════════════════════════
   TF CONTROL — contadores que chegam sozinhos dos clientes
   Só leitura; aprovar, recusar e encerrar instalações é do master (conferido no banco).
   Todo texto vindo do cliente entra por textContent, nunca por innerHTML.
═══════════════════════════════════════════════════════ */
var _tfc = { aba: 'maquinas', cliente: null, modo: 'agora', data: '', busca: '', vez: 0 };
var _TFC_ATRASO_LEITURA_H = 36;  // leituras às 8h, 12h e 16h: 36 h cobre um dia parado
var _TFC_ATRASO_CONTATO_H = 2;   // o TF Control faz contato a cada 15 minutos

// ---------- Apoio ----------
function _tfcEl(tag, atributos) {
  var el = document.createElement(tag);
  Object.keys(atributos || {}).forEach(function (k) {
    var v = atributos[k];
    if (v === null || v === undefined || v === false) return;
    if (k === 'texto') el.textContent = v;
    else if (k === 'classe') el.className = v;
    else if (k.slice(0, 2) === 'on') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  });
  for (var i = 2; i < arguments.length; i++) {
    [].concat(arguments[i]).forEach(function (f) {
      if (f !== null && f !== undefined && f !== false) el.appendChild(typeof f === 'object' ? f : document.createTextNode(String(f)));
    });
  }
  return el;
}
function _tfcBotao(texto, icone, classe, aoClicar) {
  return _tfcEl('button', { type: 'button', classe: classe, onclick: aoClicar }, _tfcEl('i', { classe: 'ti ' + icone }), ' ' + texto);
}
function _tfcBadge(texto, classe, dica) { return _tfcEl('span', { classe: 'badge ' + classe, texto: texto, title: dica }); }
function _tfcSub(texto, classe) { return _tfcEl('div', { classe: 'tfc-sub ' + (classe || ''), texto: texto }); }
function _tfcAviso(texto) { return _tfcEl('div', { classe: 'tbl-empty', texto: texto }); }
function _tfcNum(n) { return n === null || n === undefined ? '—' : Number(n).toLocaleString('pt-BR'); }
function _tfcQuando(iso) {
  return iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
}
function _tfcHoras(iso) { return iso ? (Date.now() - new Date(iso).getTime()) / 3600000 : Infinity; }
function _tfcHoje() { return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }); }
function _tfcDataBr(iso) { return iso.split('-').reverse().join('/'); }
function _tfcCnpj(c) { return (c || '').length === 14 ? c.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5') : (c || '—'); }
function _tfcMaster() { return !!(_erpPerfil && _erpPerfil.acesso_total); }

async function _tfcRpc(nome, args) {
  var r = await sf('/rest/v1/rpc/' + nome, { method: 'POST', body: JSON.stringify(args || {}) });
  if (!r.ok) throw new Error((r.data && r.data.message) || 'Não foi possível carregar. Tente de novo.');
  return r.data;
}
async function _tfcLer(caminho) {
  var r = await sf('/rest/v1/' + caminho);
  if (!r.ok) throw new Error((r.data && r.data.message) || 'Não foi possível carregar. Tente de novo.');
  return r.data || [];
}
function _tfcTabela(colunas, linhas) {
  return _tfcEl('div', { classe: 'table-wrap tfc-rolagem' }, _tfcEl('table', { classe: 'erp-table' },
    _tfcEl('thead', {}, _tfcEl('tr', {}, colunas.map(function (c) { return _tfcEl('th', { texto: c.replace(/^>/, ''), classe: c[0] === '>' ? 'tfc-num' : null }); }))),
    _tfcEl('tbody', {}, linhas)));
}

// ---------- Entrada ----------
async function tfControlCarregar() {
  var corpo = document.getElementById('tfc-corpo');
  var vez = ++_tfc.vez; // resposta atrasada de uma tela anterior é descartada
  tfcMostrarAbas();
  corpo.replaceChildren(_tfcEl('div', { classe: 'tbl-loading', texto: 'Carregando...' }));
  var nos;
  try {
    nos = _tfc.aba === 'instalacoes' ? await _tfcInstalacoes() : _tfc.cliente ? await _tfcCliente() : await _tfcClientes();
  } catch (e) { nos = [_tfcAviso(e.message)]; }
  if (vez === _tfc.vez) corpo.replaceChildren.apply(corpo, nos);
}
function tfcMostrarAbas() {
  document.querySelectorAll('#tfc-abas button').forEach(function (b) {
    var ativa = b.getAttribute('data-aba') === _tfc.aba;
    b.className = ativa ? 'btn-primary' : 'btn-secondary';
    b.setAttribute('aria-pressed', String(ativa));
  });
}
function tfcAba(aba) { _tfc.aba = aba; _tfc.cliente = null; tfControlCarregar(); }

// ---------- Lista de clientes ----------
async function _tfcClientes() {
  var r = await Promise.all([_tfcRpc('tf_resumo_clientes'), _tfcLer('tf_instalacoes?status=eq.pendente&select=id')]);
  var clientes = r[0], pendentes = r[1].length, nos = [];
  if (pendentes) {
    nos.push(_tfcEl('div', { classe: 'tfc-faixa' },
      _tfcEl('span', { texto: pendentes === 1 ? '1 instalação aguardando aprovação.' : pendentes + ' instalações aguardando aprovação.' }),
      _tfcBotao('Ver instalações', 'ti-plug-connected', 'btn-secondary', function () { tfcAba('instalacoes'); })));
  }
  if (!clientes.length) return nos.concat(_tfcAviso('Nenhum cliente conectado ainda. O pedido de conexão feito no TF Control aparece em Instalações.'));
  var linhas = clientes.map(function (c) {
    var semContato = c.instalacoes_ativas && _tfcHoras(c.ultimo_contato) > _TFC_ATRASO_CONTATO_H;
    var abrir = function () { _tfc.cliente = { id: c.cliente_id, nome: c.razao_social, codigo: c.codigo }; _tfc.modo = 'agora'; tfControlCarregar(); };
    var tr = _tfcEl('tr', {},
      _tfcEl('td', {}, _tfcEl('strong', { texto: c.razao_social }), _tfcSub('Código ' + (c.codigo || '—'))),
      _tfcEl('td', {}, !c.instalacoes_ativas ? _tfcBadge('Desconectado', 'badge-inactive') : semContato ? _tfcBadge('Sem contato', 'badge-critical') : _tfcBadge('Conectado', 'badge-ok'),
        c.ultimo_contato ? _tfcSub('Último contato: ' + _tfcQuando(c.ultimo_contato)) : null),
      _tfcEl('td', { classe: 'tfc-num', texto: c.em_dia + ' de ' + c.maquinas }),
      _tfcEl('td', { classe: 'tfc-num' }, c.alertas ? _tfcBadge(c.alertas, 'badge-low') : '0'),
      _tfcEl('td', { classe: 'tfc-num' }, c.recusadas ? _tfcBadge(c.recusadas, 'badge-critical') : '0'),
      _tfcEl('td', {}, _tfcBotao('Abrir', 'ti-chevron-right', 'btn-secondary', abrir)));
    tr._busca = (c.razao_social + ' ' + (c.codigo || '')).toUpperCase();
    return tr;
  });
  var filtrar = function () { linhas.forEach(function (tr) { tr.style.display = tr._busca.indexOf(_tfc.busca) >= 0 ? '' : 'none'; }); };
  filtrar();
  return nos.concat(
    _tfcEl('div', { classe: 'view-filters' }, _tfcEl('input', { type: 'text', placeholder: 'Buscar cliente', 'aria-label': 'Buscar cliente', value: _tfc.busca,
      oninput: function (e) { _tfc.busca = e.target.value.trim().toUpperCase(); filtrar(); } })),
    _tfcTabela(['Cliente', 'Conexão', '>Leituras em dia', '>Alertas', '>Recusadas', ''], linhas));
}

// ---------- Um cliente ----------
async function _tfcCliente() {
  var c = _tfc.cliente, naData = _tfc.modo === 'data';
  if (!_tfc.data) _tfc.data = _tfcHoje();
  var id = encodeURIComponent(c.id);
  var r = await Promise.all([
    naData ? _tfcRpc('tf_contadores_na_data', { p_cliente: c.id, p_data: _tfc.data }) : _tfcRpc('tf_painel_cliente', { p_cliente: c.id }),
    _tfcLer('tf_instalacoes?cliente_id=eq.' + id + '&status=eq.aprovada&select=id,computador,versao_tf,ultimo_contato,fila_pendente'),
    _tfcLer('tf_recusas?cliente_id=eq.' + id + '&resolvida_em=is.null&select=instalacao_id,serial,motivo,codigo_teffe_local,modelo,ip,ultima_em&order=ultima_em.desc')
  ]);
  var ativas = r[1], ids = ativas.map(function (i) { return i.id; });
  var recusas = r[2].filter(function (x) { return ids.indexOf(x.instalacao_id) >= 0; });
  var modo = function (m) { return function () { _tfc.modo = m; tfControlCarregar(); }; };
  var nos = [
    _tfcEl('div', { classe: 'tfc-topo' },
      _tfcBotao('Voltar', 'ti-arrow-left', 'btn-secondary', function () { _tfc.cliente = null; tfControlCarregar(); }),
      _tfcEl('div', {}, _tfcEl('h2', { texto: c.nome }), _tfcSub('Código ' + (c.codigo || '—')))),
    _tfcEl('div', { classe: 'tfc-conexoes' }, ativas.length ? ativas.map(function (i) {
      var atrasado = _tfcHoras(i.ultimo_contato) > _TFC_ATRASO_CONTATO_H;
      return _tfcEl('div', {}, _tfcBadge(atrasado ? 'Sem contato' : 'Conectado', atrasado ? 'badge-critical' : 'badge-ok'),
        ' ' + (i.computador || 'Computador') + ' · versão ' + (i.versao_tf || '—') + ' · último contato ' + _tfcQuando(i.ultimo_contato) +
        (i.fila_pendente ? ' · ' + _tfcNum(i.fila_pendente) + ' itens ainda por enviar' : ''));
    }) : _tfcBadge('Nenhuma instalação conectada', 'badge-inactive')),
    _tfcEl('div', { classe: 'view-filters' },
      _tfcBotao('Situação agora', 'ti-activity', naData ? 'btn-secondary' : 'btn-primary', modo('agora')),
      _tfcBotao('Contadores em uma data', 'ti-calendar', naData ? 'btn-primary' : 'btn-secondary', modo('data')),
      naData ? _tfcEl('input', { type: 'date', id: 'tfc-data', 'aria-label': 'Data', value: _tfc.data, max: _tfcHoje(),
        onchange: function (e) { if (e.target.value) { _tfc.data = e.target.value; tfControlCarregar(); } } }) : null)
  ];
  if (!r[0].length) nos.push(_tfcAviso('Este cliente não tem máquinas em contrato ativo.'));
  else nos = nos.concat(naData ? _tfcTabelaData(r[0]) : _tfcTabelaAgora(r[0]));
  if (recusas.length) nos.push(_tfcEl('h3', { classe: 'tfc-titulo', texto: 'Máquinas recusadas' }),
    _tfcSub('O TF Control mandou estas séries, mas elas não puderam ser ligadas a este cliente. Nenhum contador delas foi gravado.'), _tfcRecusas(recusas));
  return nos;
}

function _tfcMaquina(m) {
  return [
    _tfcEl('td', {}, _tfcEl('strong', { texto: m.codigo_teffe || '—' }), _tfcSub([m.marca, m.modelo].filter(Boolean).join(' ')),
      m.no_contrato ? null : _tfcBadge('Fora de contrato ativo', 'badge-inactive')),
    _tfcEl('td', { texto: m.serial || '—' })
  ];
}
var _TFC_ORIGEM_PB = { igual_ao_total: '= total', total_menos_colorido: 'calculado' };
function _tfcContadores(m) {
  var folhas = m.unidade_total === 8;
  return [
    _tfcEl('td', { classe: 'tfc-num' }, _tfcNum(m.pb), m.pb !== null && _TFC_ORIGEM_PB[m.pb_origem] ? _tfcSub(_TFC_ORIGEM_PB[m.pb_origem], 'tfc-hora') : null),
    _tfcEl('td', { classe: 'tfc-num' }, m.colorida === false ? _tfcSub('não se aplica') : _tfcNum(m.colorido)),
    _tfcEl('td', { classe: 'tfc-num' }, _tfcEl('strong', { texto: _tfcNum(m.total) }), folhas ? _tfcSub('em folhas') : null)
  ];
}
var _TFC_CONTADOR = { total: 'Total', pb: 'P&B', colorido: 'Colorido' };
function _tfcConferir(m) {
  var nos = (m.quedas || []).slice(0, 3).map(function (q) {
    return _tfcEl('div', { classe: 'tfc-alerta critico', texto: _TFC_CONTADOR[q.contador] + ' diminuiu de ' + _tfcNum(q.de) + ' para ' + _tfcNum(q.para) + ' em ' + _tfcQuando(q.lido_em) });
  });
  var avisos = m.avisos || [];
  if (avisos.indexOf('salto_grande') >= 0) nos.push(_tfcEl('div', { classe: 'tfc-alerta', texto: 'Salto de mais de 50.000 páginas na última leitura' }));
  if (avisos.indexOf('unidade_mudou') >= 0) nos.push(_tfcEl('div', { classe: 'tfc-alerta', texto: 'A máquina mudou de impressões para folhas, ou o contrário' }));
  if (avisos.indexOf('relogio_adiantado') >= 0) nos.push(_tfcEl('div', { classe: 'tfc-alerta', texto: 'Relógio do computador do cliente adiantado' }));
  if (avisos.indexOf('serie_nao_conferida') >= 0) nos.push(_tfcEl('div', { classe: 'tfc-alerta', texto: 'A máquina não informou a série nesta leitura' }));
  if (m.origem_contadores === 'não confirmada') nos.push(_tfcEl('div', { classe: 'tfc-alerta', texto: 'Contadores não confirmados pelo assistente do TF Control' }));
  return nos;
}

var _TFC_ERROS = {
  poucoPapel: 'Pouco papel', semPapel: 'Sem papel', poucoToner: 'Toner baixo', semToner: 'Sem toner ou suprimento ausente',
  suprimentoAusente: 'Sem toner ou suprimento ausente', tampaAberta: 'Tampa aberta', atolamento: 'Papel atolado',
  impressoraNaoPronta: 'Impressora não está pronta', servico: 'Chamar assistência técnica', bandejaEntradaAusente: 'Bandeja fora do lugar',
  bandejaSaidaAusente: 'Bandeja fora do lugar', saidaCheia: 'Saída de papel cheia', saidaQuaseCheia: 'Saída de papel quase cheia'
};
function _tfcTituloAlerta(chave, consumiveis) {
  var p = String(chave).split(':');
  if (p[0] === 'rede') return 'Não foi possível ler o equipamento';
  if (p[0] === 'serie') return p[1] === 'divergente' ? 'IP mudou ou outro equipamento neste IP' : 'Número de série não conferido';
  if (p[0] === 'dispositivo') return p[1] === 'parado' ? 'Equipamento parado' : 'Equipamento pede atenção';
  if (p[0] === 'papel') return p[1] === 'semPapel' ? 'Sem papel' : 'Pouco papel';
  if (p[0] === 'erro') return _TFC_ERROS[p[1]] || 'Manutenção preventiva';
  if (p[0] === 'consumivel') {
    var c = (consumiveis || []).find(function (x) { return x.indice === p[1]; }) || {};
    if (c.tipo === 'residuo' || p[2] === 'cheio' || p[2] === 'quase cheio') return 'Recipiente de resíduo ' + (p[2] === 'cheio' ? 'cheio' : 'quase cheio');
    var nome = _tfcNomeConsumivel(c);
    return p[2] === 'vazio' ? nome + ' no fim' : nome + (c.tipo === 'toner' || c.tipo === 'tinta' ? ' baixo' : ' perto do fim');
  }
  return 'Aviso do próprio equipamento';
}
var _TFC_CORES = { preto: 'preto', ciano: 'ciano', magenta: 'magenta', amarelo: 'amarelo' };
function _tfcNomeConsumivel(c) {
  if (c.tipo === 'toner') return 'Toner ' + (_TFC_CORES[c.cor] || '');
  if (c.tipo === 'tinta') return 'Nível de tinta ' + (_TFC_CORES[c.cor] || '');
  return { cilindro: 'Cilindro', fusor: 'Fusor', revelador: 'Revelador', residuo: 'Recipiente de resíduo' }[c.tipo] || c.descricao || 'Suprimento';
}
function _tfcToner(consumiveis) {
  // Toner e tinta sempre; as outras peças só quando pedem atenção.
  var nos = (consumiveis || []).filter(function (c) {
    return c.tipo === 'toner' || c.tipo === 'tinta' || ['baixo', 'vazio', 'quase cheio', 'cheio'].indexOf(c.estado) >= 0;
  }).map(function (c) {
    var ruim = c.estado === 'vazio' || c.estado === 'cheio', atencao = c.estado === 'baixo' || c.estado === 'quase cheio';
    var nome = c.tipo === 'toner' || c.tipo === 'tinta' ? (_TFC_CORES[c.cor] || c.descricao || c.tipo) : _tfcNomeConsumivel(c);
    var valor = c.percentual === null || c.percentual === undefined ? (c.estado === 'desconhecido' ? 'não informado' : c.estado) : Math.round(c.percentual) + '%';
    return _tfcEl('div', { classe: 'tfc-toner' }, _tfcEl('span', { classe: 'tfc-cor ' + (_TFC_CORES[c.cor] || '') }),
      _tfcEl('span', { classe: ruim ? 'tfc-ruim' : atencao ? 'tfc-atencao' : null, texto: nome + ' ' + valor,
        title: c.tipo_nivel === 'em degraus' ? 'A máquina informa em degraus; o valor é aproximado.' : null }));
  });
  return nos.length ? nos : _tfcSub('não informado');
}

function _tfcTabelaAgora(maquinas) {
  var linhas = maquinas.map(function (m) {
    var alertas = (m.alertas || []).map(function (a) {
      return _tfcEl('div', { classe: 'tfc-alerta' + (a.nivel === 'critico' ? ' critico' : ''), texto: _tfcTituloAlerta(a.chave, m.consumiveis), title: 'Desde ' + _tfcQuando(a.aberto_em) });
    }).concat(_tfcConferir(m));
    var leitura = !m.lido_em ? [_tfcBadge('Sem leitura', 'badge-inactive'), _tfcSub(m.tf_id ? 'Ainda sem contador' : 'O TF Control ainda não enviou esta máquina')]
      : [_tfcEl('div', { texto: _tfcQuando(m.lido_em) }), _tfcHoras(m.lido_em) > _TFC_ATRASO_LEITURA_H ? _tfcBadge('Atrasada', 'badge-critical') : null];
    if (m.tf_id && m.online === false) leitura.push(_tfcBadge('Offline', 'badge-low', 'Conferido em ' + _tfcQuando(m.ultimo_status_em)));
    if (m.tf_id && !m.ativa) leitura.push(_tfcBadge('Desativada no TF Control', 'badge-inactive'));
    return _tfcEl('tr', {}, _tfcMaquina(m), _tfcEl('td', { texto: m.setor || '—' }), _tfcEl('td', { classe: 'tfc-hora', texto: m.ip || '—' }), _tfcContadores(m),
      _tfcEl('td', {}, _tfcToner(m.consumiveis)), _tfcEl('td', {}, alertas.length ? alertas : _tfcSub('nenhum')), _tfcEl('td', {}, leitura));
  });
  return [_tfcTabela(['Código Teffe', 'Série', 'Setor', 'IP', '>P&B', '>Colorido', '>Total', 'Toner / tinta', 'Alertas', 'Última leitura'], linhas)];
}

function _tfcTabelaData(maquinas) {
  var data = _tfc.data, fimDoDia = new Date(data + 'T23:59:59-03:00').getTime();
  var nos = [_tfcSub('Última leitura de cada máquina até ' + _tfcDataBr(data) + ' às 23:59. Nenhum valor é estimado e nada aqui altera os fechamentos.', 'tfc-explica')];
  var linhas = maquinas.map(function (m) {
    var leitura, conferir = _tfcConferir(m);
    if (m.lido_em) {
      var dias = Math.floor((fimDoDia - new Date(m.lido_em).getTime()) / 86400000);
      leitura = [_tfcEl('span', { classe: 'tfc-hora', texto: _tfcQuando(m.lido_em) }), dias >= 1 && data <= _tfcHoje() ? _tfcBadge(dias === 1 ? '1 dia antes' : dias + ' dias antes', 'badge-low') : null];
    } else leitura = [_tfcBadge('Sem leitura', 'badge-critical')];
    if (m.proxima_em) leitura.push(_tfcSub('Próxima: ' + _tfcNum(m.proximo_total) + ' em ' + _tfcQuando(m.proxima_em)));
    return _tfcEl('tr', {}, _tfcMaquina(m), _tfcEl('td', { texto: m.contrato_numero || '—' }), _tfcEl('td', { texto: m.setor || '—' }), _tfcContadores(m),
      _tfcEl('td', {}, leitura), _tfcEl('td', {}, conferir.length ? conferir : _tfcSub('nada')));
  });
  nos.push(_tfcTabela(['Código Teffe', 'Série', 'Contrato', 'Setor', '>P&B', '>Colorido', '>Total', 'Leitura usada', 'Conferir'], linhas));

  // Soma por contrato: só quando faz sentido somar.
  var contratos = {};
  maquinas.filter(function (m) { return m.no_contrato; }).forEach(function (m) { (contratos[m.contrato_numero || '—'] = contratos[m.contrato_numero || '—'] || []).push(m); });
  Object.keys(contratos).forEach(function (n) {
    var ms = contratos[n], com = ms.filter(function (m) { return m.total !== null; });
    var unidades = com.map(function (m) { return m.unidade_total; }).filter(function (u, i, v) { return v.indexOf(u) === i; });
    var soma = function (campo) { return com.reduce(function (t, m) { return t + Number(m[campo] || 0); }, 0); };
    var semPb = com.some(function (m) { return m.pb === null; });
    nos.push(_tfcEl('div', { classe: 'tfc-soma' }, _tfcEl('strong', { texto: 'Contrato ' + n + ': ' }),
      !com.length ? 'nenhuma máquina com leitura até a data.'
        : unidades.length > 1 ? 'sem soma, porque há máquinas que contam em unidades diferentes.'
          : 'total ' + _tfcNum(soma('total')) + (semPb ? '' : ' (P&B ' + _tfcNum(soma('pb')) + ' + colorido ' + _tfcNum(soma('colorido')) + ')') + ' ',
      com.length && com.length < ms.length ? _tfcBadge('Parcial: ' + com.length + ' de ' + ms.length + ' máquinas', 'badge-critical') : null));
  });
  return nos;
}

var _TFC_RECUSA = {
  sem_serie: 'O TF Control não informou a série. Preencha a série da máquina no TF Control.',
  serie_desconhecida: 'Série não cadastrada em Equipamentos. Confira o cadastro.',
  serie_de_outro_cliente: 'A série está no contrato ativo de outro cliente.',
  fora_de_contrato: 'A máquina existe no ERP, mas não está em contrato ativo.',
  serie_repetida_no_erp: 'Há mais de um equipamento no ERP com esta série. Corrija o cadastro.',
  serie_divergente: 'Outra máquina respondeu no lugar da esperada. Confira o IP no TF Control.'
};
function _tfcRecusas(recusas) {
  return _tfcTabela(['Série', 'Modelo', 'IP', 'Motivo', 'Última vez'], recusas.map(function (r) {
    return _tfcEl('tr', {}, _tfcEl('td', {}, _tfcEl('strong', { texto: r.serial || '(vazia)' }), r.codigo_teffe_local ? _tfcSub('Código no TF Control: ' + r.codigo_teffe_local) : null),
      _tfcEl('td', { texto: r.modelo || '—' }), _tfcEl('td', { texto: r.ip || '—' }), _tfcEl('td', { texto: _TFC_RECUSA[r.motivo] || r.motivo }), _tfcEl('td', { classe: 'tfc-hora', texto: _tfcQuando(r.ultima_em) }));
  }));
}

// ---------- Instalações ----------
async function _tfcInstalacoes() {
  var lista = await _tfcLer('tf_instalacoes?select=id,status,nome_informado,cnpj_informado,computador,versao_tf,seriais_informados,substitui_instalacao_id,' +
    'solicitado_em,encerrado_em,motivo_encerramento,ultimo_contato,clientes(codigo,razao_social)&order=solicitado_em.desc');
  var master = _tfcMaster(), por = function (s) { return lista.filter(function (i) { return s.indexOf(i.status) >= 0; }); };
  var pendentes = por(['pendente']), ativas = por(['aprovada']), fim = por(['recusada', 'revogada']);
  var nos = [_tfcEl('h3', { classe: 'tfc-titulo', texto: 'Aguardando aprovação' })];
  if (!master) nos.push(_tfcSub('Só o master aprova, recusa ou encerra instalações.', 'tfc-explica'));
  nos.push(!pendentes.length ? _tfcAviso('Nenhum pedido aguardando.') : _tfcTabela(['Quem pediu', 'Computador', '>Máquinas', 'Pedido em', ''], pendentes.map(function (i) {
    return _tfcEl('tr', {}, _tfcEl('td', {}, _tfcEl('strong', { texto: i.nome_informado || '(sem nome)' }), _tfcSub('CNPJ informado: ' + _tfcCnpj(i.cnpj_informado))),
      _tfcEl('td', {}, i.computador || '—', _tfcSub('versão ' + (i.versao_tf || '—'))), _tfcEl('td', { classe: 'tfc-num', texto: (i.seriais_informados || []).length }),
      _tfcEl('td', { classe: 'tfc-hora', texto: _tfcQuando(i.solicitado_em) }),
      _tfcEl('td', {}, master ? _tfcEl('div', { classe: 'tfc-acoes' }, _tfcBotao('Conferir e aprovar', 'ti-check', 'btn-primary', function () { tfcAbrirAprovacao(i); }),
        _tfcBotao('Recusar', 'ti-x', 'btn-danger', function () { tfcEncerrar(i, 'tf_recusar_instalacao', 'Recusar este pedido de conexão?'); })) : null));
  })));
  nos.push(_tfcEl('h3', { classe: 'tfc-titulo', texto: 'Conectadas' }));
  nos.push(!ativas.length ? _tfcAviso('Nenhuma instalação conectada.') : _tfcTabela(['Cliente', 'Computador', 'Último contato', ''], ativas.map(function (i) {
    return _tfcEl('tr', {}, _tfcEl('td', {}, _tfcEl('strong', { texto: (i.clientes && i.clientes.razao_social) || '(cliente excluído)' })), _tfcEl('td', {}, i.computador || '—', _tfcSub('versão ' + (i.versao_tf || '—'))),
      _tfcEl('td', {}, _tfcEl('span', { classe: 'tfc-hora', texto: _tfcQuando(i.ultimo_contato) }), _tfcHoras(i.ultimo_contato) > _TFC_ATRASO_CONTATO_H ? _tfcBadge('Sem contato', 'badge-critical') : null),
      _tfcEl('td', {}, master ? _tfcBotao('Encerrar', 'ti-plug-off', 'btn-danger', function () {
        tfcEncerrar(i, 'tf_revogar_instalacao', 'Encerrar esta conexão? O ERP deixa de receber os contadores deste computador na hora. As leituras já recebidas ficam. Para voltar, será preciso um novo pedido.');
      }) : null));
  })));
  if (fim.length) nos.push(_tfcEl('details', {}, _tfcEl('summary', { classe: 'tfc-titulo', texto: 'Encerradas e recusadas (' + fim.length + ')' }),
    _tfcTabela(['Quem', 'Computador', 'Situação', 'Quando', 'Motivo'], fim.map(function (i) {
      return _tfcEl('tr', {}, _tfcEl('td', { texto: (i.clientes && i.clientes.razao_social) || i.nome_informado || '—' }), _tfcEl('td', { texto: i.computador || '—' }),
        _tfcEl('td', {}, _tfcBadge(i.status === 'recusada' ? 'Recusada' : 'Encerrada', 'badge-inactive')), _tfcEl('td', { classe: 'tfc-hora', texto: _tfcQuando(i.encerrado_em) }), _tfcEl('td', { texto: i.motivo_encerramento || '—' }));
    }))));
  return nos;
}

async function tfcEncerrar(inst, funcao, pergunta) {
  if (!confirm(pergunta + '\n\n' + ((inst.clientes && inst.clientes.razao_social) || inst.nome_informado || '') + ' · ' + (inst.computador || ''))) return;
  try { await _tfcRpc(funcao, { p_instalacao: inst.id }); } catch (e) { alert(e.message); }
  tfControlCarregar();
}

async function tfcAbrirAprovacao(inst) {
  var corpo = document.getElementById('tfc-aprovar-corpo'), botao = document.getElementById('tfc-aprovar-btn');
  document.getElementById('modal-tfc-aprovar').classList.add('open');
  botao.disabled = true; botao.onclick = null;
  corpo.replaceChildren(_tfcEl('div', { classe: 'tbl-loading', texto: 'Carregando...' }));
  var sugestoes, clientes;
  try {
    var r = await Promise.all([_tfcRpc('tf_sugerir_cliente', { p_instalacao: inst.id }), _tfcLer('clientes?select=id,codigo,razao_social&order=razao_social.asc')]);
    sugestoes = r[0]; clientes = r[1];
  } catch (e) { corpo.replaceChildren(_tfcAviso(e.message)); return; }
  var melhor = sugestoes[0];
  var select = _tfcEl('select', { id: 'tfc-ap-cliente' }, _tfcEl('option', { value: '', texto: 'Escolha o cliente' }), clientes.map(function (c) {
    return _tfcEl('option', { value: c.id, texto: (c.codigo ? c.codigo + ' · ' : '') + c.razao_social, selected: !!melhor && melhor.cliente_id === c.id });
  }));
  var codigo = _tfcEl('input', { type: 'text', id: 'tfc-ap-codigo', maxlength: 7, autocomplete: 'off', placeholder: 'EX.: K7M2QP' });
  var anterior = inst.substitui_instalacao_id ? _tfcEl('input', { type: 'checkbox', id: 'tfc-ap-anterior', checked: true }) : null;
  var erro = _tfcEl('div', { classe: 'tfc-erro', role: 'alert' });
  corpo.replaceChildren(
    _tfcEl('p', {}, _tfcEl('strong', { texto: inst.nome_informado || '(sem nome)' }), ' pediu conexão pelo computador ', _tfcEl('strong', { texto: inst.computador || '—' }),
      ' em ' + _tfcQuando(inst.solicitado_em) + '. CNPJ informado: ' + _tfcCnpj(inst.cnpj_informado) + '.'),
    _tfcEl('div', { classe: 'tfc-faixa' }, melhor
      ? melhor.razao_social + ': ' + melhor.series_encontradas + ' de ' + melhor.series_informadas + ' séries estão no contrato ativo' + (melhor.cnpj_confere ? ', e o CNPJ confere.' : '. O CNPJ informado não confere com o cadastro.')
      : 'Nenhuma série informada está em contrato ativo. Confirme com o cliente antes de aprovar.'),
    sugestoes.length > 1 ? _tfcSub('Também há séries ou CNPJ de: ' + sugestoes.slice(1).map(function (s) { return s.razao_social + ' (' + s.series_encontradas + ')'; }).join(', ')) : '',
    _tfcEl('div', { classe: 'fg' }, _tfcEl('label', { for: 'tfc-ap-cliente', texto: 'Cliente' }), select),
    _tfcEl('div', { classe: 'fg' }, _tfcEl('label', { for: 'tfc-ap-codigo', texto: 'Código que aparece no TF Control do cliente' }), codigo,
      _tfcSub('Peça o código ao responsável por um canal que você já conhece. É a garantia de que o pedido é mesmo dele.')),
    anterior ? _tfcEl('label', { classe: 'tfc-marcar' }, anterior, ' Este computador substitui outro. Encerrar a conexão anterior.') : '',
    erro);
  codigo.focus();
  botao.disabled = false;
  botao.onclick = async function () {
    erro.textContent = !select.value ? 'Escolha o cliente.' : codigo.value.replace(/[^A-Za-z0-9]/g, '').length !== 6 ? 'O código tem 6 letras ou números.' : '';
    if (erro.textContent) return;
    botao.disabled = true;
    try {
      await _tfcRpc('tf_aprovar_instalacao', { p_instalacao: inst.id, p_cliente: select.value, p_codigo: codigo.value, p_revogar_anterior: anterior ? anterior.checked : false });
      fecharModal('modal-tfc-aprovar'); tfControlCarregar();
    } catch (e) { erro.textContent = e.message; botao.disabled = false; }
  };
}
