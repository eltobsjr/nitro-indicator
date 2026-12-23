// Painel do Nitro na Moldura (contrato `eltobPainel`, da barra Eltob). A barra entrega as peças em `p`;
// aqui só se diz o que mostrar. Os comandos são os mesmos do menu de sempre.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {loadModes, activeModeId} from './store.js';
import {fanBackend, fanState, readText} from './utils.js';
import {PeripheralsDialog, listInputDevices} from './peripherals.js';

const TRACO = {'low-power': 'leaf', quiet: 'moon', balanced: 'half', 'balanced-performance': 'bolt'};
const NOME = {'low-power': 'Eco', quiet: 'Silencioso', balanced: 'Equilibrado', 'balanced-performance': 'Performance'};
const VENTO = [{id: 'auto', nome: 'Automático'}, {id: 'max', nome: 'Máximo'}, {id: 'curve', nome: 'Curva'}];
const QUEM = {auto: 'BIOS no controle', max: 'no máximo', curve: 'seguindo a curva', custom: 'velocidade fixa'};
const RPM_MAX = 6000;

const mil = n => String(n).replace(/\B(?=(\d{3})+$)/g, '.');
const quente = (t, amarelo = 75, vermelho = 90) => (t >= vermelho ? 'brasa' : t >= amarelo ? 'ouro' : '');

/** Memória, processador, rede e disco, lidos do /proc. */
class Maquina {
    ram() {
        const m = readText('/proc/meminfo') ?? '', le = k => Number(new RegExp(`${k}:\\s+(\\d+)`).exec(m)?.[1] ?? 0);
        const total = le('MemTotal');
        return total ? 1 - le('MemAvailable') / total : null;
    }

    // os dois próximos comparam com a leitura anterior; a primeira vez não tem resposta
    cpu() {
        const n = (readText('/proc/stat') ?? '').split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
        const total = n.slice(0, 8).reduce((a, b) => a + b, 0), livre = n[3] + n[4], antes = this._cpu;
        if (!antes || total - antes[0] > 20)
            this._cpu = [total, livre];
        if (antes && total - antes[0] > 20)
            this._uso = 1 - (livre - antes[1]) / (total - antes[0]);
        return this._uso ?? null;
    }

    rede() {
        let soma = 0;
        for (const l of (readText('/proc/net/dev') ?? '').split('\n')) {
            const m = /^\s*(en|wl|ww|eth)\S*:\s*(.*)$/.exec(l);
            if (m) {
                const c = m[2].trim().split(/\s+/).map(Number);
                soma += c[0] + c[8];
            }
        }
        const t = GLib.get_monotonic_time(), antes = this._rede;
        if (!antes || t - antes[0] > 800000)
            this._rede = [t, soma];
        if (antes && t - antes[0] > 800000)
            this._taxa = Math.max(0, soma - antes[1]) / ((t - antes[0]) / 1e6);
        const v = this._taxa;
        return v === undefined ? '—' : v >= 1e6 ? `${Math.round(v / 1e6)} MB/s` : `${Math.round(v / 1e3)} kB/s`;
    }

    disco() {
        try {
            const i = Gio.File.new_for_path('/').query_filesystem_info('filesystem::size,filesystem::free', null);
            const total = i.get_attribute_uint64('filesystem::size'), livre = i.get_attribute_uint64('filesystem::free');
            return [`${Math.round((total - livre) / 1e9)} GB`, (total - livre) / total];
        } catch {
            return ['—', 0];
        }
    }
}

export function painel(ind, p, ativo) {
    const maq = new Maquina();
    const perfis = ind._modes.map(m => ({id: m.id, nome: NOME[m.id] ?? m.label()}));
    const temp = v => (v === null || v === undefined ? '—' : `${Math.round(v)} °C`);
    const gpu = () => {
        if (!ind._gpuActive())
            return null;
        ind._queryGpu();
        return Date.now() - ind._gpuAt < 15000 ? ind._gpu : null;
    };

    const perfil = () => {
        const s = p.seletor(perfis, ind._current, id => {
            ind._apply(id, true);
            s.marca(id);
        });
        return [s, () => s.marca(ind._pending ?? ind._readProfile())];
    };
    const vento = () => {
        const s = p.seletor(VENTO, null, id => {
            ind._setFan(id, true);
            s.marca(id);
        });
        return [s, () => {
            const b = fanBackend(ind._acer), e = fanState(b);
            s.marca(e === 'unknown' ? ind._ext.loadState(GLib.build_filenamev([GLib.get_user_state_dir(), 'nitro', 'fan'])) : e);
            s.opacity = b ? 255 : 110;
            s.reactive = !!b;
        }];
    };
    const quemVento = () => {
        const b = fanBackend(ind._acer);
        return b ? QUEM[fanState(b)] ?? 'BIOS no controle' : 'sem controle: módulo nitro_fan fora';
    };
    const medidas = comUso => {
        const m = {cpu: p.medida('CPU', '—', 0), gpu: p.medida('GPU', '—', 0), v1: p.medida('Ventoinha 1', '—', 0), v2: p.medida('Ventoinha 2', '—', 0)};
        if (comUso)
            Object.assign(m, {uso: p.medida('Processador', '—', 0), disco: p.medida('Armazenamento', '—', 0)});
        const g = p.grade(2, Object.values(m), 16, 24);
        g.style = 'margin-top: 18px;';
        return [g, () => {
            const t = ind._cpuTemp(), v = gpu();
            m.cpu.poe(temp(t), (t ?? 0) / 100, quente(t ?? 0));
            m.gpu.poe(v ? temp(v.temp) : 'Parada', (v?.temp ?? 0) / 100, quente(v?.temp ?? 0, 75, 87));
            for (const [k, f] of [['v1', 'fan1'], ['v2', 'fan2']]) {
                const r = ind._fanRpm(f);
                m[k].poe(r === null ? '—' : `${mil(r)} rpm`, (r ?? 0) / RPM_MAX);
            }
            if (comUso) {
                const u = maq.cpu();
                m.uso.poe(u === null ? '—' : `${Math.round(u * 100)}%`, u ?? 0, quente((u ?? 0) * 100, 85, 96));
                m.disco.poe(...maq.disco());
            }
        }];
    };
    const carga = longa => {
        if (ind._batteryLimit() === null)
            return null;
        const a = p.alternador({icone: 'bat', nome: 'Limitar a carga', aoClicar: () => ind._setBatteryLimit(!ind._batteryLimit(), true)});
        a.style = 'margin-top: 18px;';
        return [a, () => {
            const on = !!ind._batteryLimit();
            a.poe({ligado: on, sub: longa && ind._batteryHealth() ? saude(ind._batteryHealth()) : on ? 'Para em 80%' : 'Carrega até 100%'});
        }];
    };
    const saude = t => t.replace(/^\w/, c => c.toUpperCase()).replace(' · ', ', ');
    const erro = () => {
        const l = p.paragrafo('', 'em-erro');
        return [l, () => {
            l.visible = ind._errorItem.visible;
            if (l.visible)
                l.text = ind._error.text;
        }];
    };
    const junta = (caixa, partes) => {
        const v = partes.filter(Boolean).map(x => (Array.isArray(x) ? x : [x]));
        v.forEach(([a]) => caixa.add_child(a));
        return () => v.forEach(([, f]) => f?.());
    };

    return {
        larguras: [460, 480, 880],
        rola: 'perfil',
        altura: 125,
        ativo,
        original: () => ind.menu,
        ilha(caixa) {
            const i = p.icone('leaf', 18), t = p.texto('', 'em-num', {x_align: 2}), r = p.texto('', 'em-num', {x_align: 2});
            for (const a of [i, t, p.fio(), p.texto('RAM', 'em-rotulo', {x_align: 2}), r])
                caixa.add_child(a);
            return () => {
                const c = ind._cpuTemp(), m = maq.ram();
                i.pinta(TRACO[ind._current] ?? 'half', 'texto');
                t.text = c === null ? '—' : `${c}°`;
                t.style = `color: ${p.COR[quente(c ?? 0) || 'texto']};`;
                r.text = m === null ? '—' : `${Math.round(m * 100)}%`;
                r.style = `color: ${p.COR[quente((m ?? 0) * 100, 80, 90) || 'texto']};`;
            };
        },
        resumo(caixa) {
            const m = [p.medida('CPU', '—', 0), p.medida('GPU', '—', 0), p.medida('RAM', '—', 0), p.medida('Rede')];
            return junta(caixa, [[p.grade(4, m, 16), () => {
                const c = ind._cpuTemp(), g = gpu(), r = maq.ram() ?? 0;
                m[0].poe(c === null ? '—' : `${c}°`, (c ?? 0) / 100, quente(c ?? 0));
                m[1].poe(g ? `${Math.round(g.temp)}°` : '—', (g?.temp ?? 0) / 100, quente(g?.temp ?? 0, 75, 87));
                m[2].poe(`${Math.round(r * 100)}%`, r, quente(r * 100, 80, 90));
                m[3].poe(maq.rede());
            }], perfil(), erro()]);
        },
        menu: caixa => junta(caixa, [erro(), perfil(), p.subtitulo('Ventoinhas'), vento(), medidas(true), carga(false)]),
        tudo(caixa, painelBarra) {
            const esq = p.coluna(''), dir = p.coluna('');
            dir.x_expand = false;
            dir.set_width(340);
            caixa.add_child(p.linha('em-duas', esq, dir));

            const titulo = p.subtitulo(''), graf = p.grafico(() => [
                {cor: 'ceu', pontos: serie(ind._history, 1)}, {cor: 'folha', pontos: serie(ind._history, 0)}]);
            const f1 = junta(esq, [erro(), perfil(), [titulo, () => (titulo.text = `Ventoinhas, ${quemVento()}`)], vento(), medidas(false),
                p.subtitulo('Temperatura, últimos 3 min'), [graf, () => graf.queue_repaint()], carga(true)]);

            const modos = loadModes(), bs = modos.map(m => p.escolha(m.name, descreve(m), false, () => ind._toggleMode(m.id)));
            const devs = p.coluna('');
            const lista = () => {
                return [...new Set(listInputDevices().map(d => d.name))].slice(0, 4);
            };
            let visto = null;
            const g = {uso: p.medida('Uso', '—', 0), mem: p.medida('Memória', '—', 0), w: p.medida('Consumo'), app: p.medida('Aplicativos')};
            const placa = p.subtitulo(''), gg = p.grade(2, Object.values(g), 16, 24);
            const f2 = junta(dir, [p.subtitulo('Modos'), ...bs.map((b, i) => [b, () => b.poe(modos[i].id === activeModeId())]),
                p.subtitulo('Periféricos'), [devs, () => {
                    const nomes = lista();
                    if (String(nomes) === visto)
                        return;
                    visto = String(nomes);
                    devs.destroy_all_children();
                    nomes.forEach(n => devs.add_child(p.escolha(n, 'Conectado', true, null)));
                }],
                p.seletor(['Testar periféricos', 'Ver Vitals'], null, id => {
                    if (id === 'Ver Vitals') {
                        painelBarra.abreMenu(Main.panel.statusArea.vitalsMenu?.menu, painelBarra.ator('nitro'));
                        return;
                    }
                    painelBarra.fecha(true);
                    new PeripheralsDialog(ind._watcher).open();
                }),
                [placa, () => {
                    const v = gpu();
                    placa.text = `${ind._gpuTitle.text || 'Placa de vídeo'}, ${ind._gpuActive() ? 'ativa' : 'dormindo'}`;
                    g.uso.poe(v ? `${Math.round(v.util)}%` : '—', (v?.util ?? 0) / 100);
                    g.mem.poe(v ? `${Math.round(v.used / 1024)} de ${Math.round(v.total / 1024)} GB` : '—', v ? v.used / v.total : 0);
                    g.w.poe(v ? `${Math.round(v.power)} W` : '—');
                    ind._gpuApps.refresh(ind._gpuActive());
                    g.app.poe(String(ind._gpuApps._procs.length));
                }], gg]);
            return () => {
                f1();
                f2();
            };
        },
        rolar(d) {
            const i = perfis.findIndex(x => x.id === (ind._pending ?? ind._current));
            const novo = perfis[Math.max(0, Math.min(perfis.length - 1, i + d))];
            if (novo && i >= 0 && novo.id !== perfis[i].id)
                ind._apply(novo.id, true);
        },
    };
}

const serie = (h, k) => [...Array(Math.max(0, 60 - h.length)).fill(null), ...h.map(s => (s[k] === null ? null : (s[k] - 30) / 70))];
const descreve = m => [NOME[m.profile], {auto: 'ventoinhas automáticas', max: 'ventoinhas no máximo', curve: 'curva de ventoinha'}[m.fan]].filter(Boolean).join(', ') || 'Modo salvo';
