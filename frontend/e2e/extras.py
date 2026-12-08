"""Navegador: caixa, lista de espera e mural de parceiros."""
import sys, re, datetime
from playwright.sync_api import sync_playwright, expect

BASE = 'http://127.0.0.1:5173'
SHOTS = 'e2e/shots'
errors, results = [], []


def watch(page, tag):
    page.on('pageerror', lambda e: errors.append(f'[{tag}] pageerror: {e}'))
    page.on('console', lambda m: m.type == 'error' and errors.append(f'[{tag}] console: {m.text}'))
    page.on('dialog', lambda d: d.accept())  # confirmações ("Tirar da fila?") são aceitas


def step(name, fn):
    try:
        fn()
        results.append(('ok', name))
    except Exception as e:  # noqa
        results.append(('FALHA', f'{name}: {str(e).splitlines()[0][:240]}'))


def shot(page, name, full=True):
    page.wait_for_timeout(400)
    page.screenshot(path=f'{SHOTS}/{name}.png', full_page=full)


tz = datetime.timezone(datetime.timedelta(hours=-3))
tomorrow = (datetime.datetime.now(tz) + datetime.timedelta(days=1)).date().isoformat()

with sync_playwright() as p:
    browser = p.chromium.launch(args=['--no-sandbox'])
    ctx = browser.new_context(viewport={'width': 1366, 'height': 860}, locale='pt-BR', accept_downloads=True)
    page = ctx.new_page()
    watch(page, 'desktop')
    code = {}

    def partners_portal():
        page.goto(f'{BASE}/parceiros?arena=sandwinner')
        expect(page.get_by_text('Thiago')).to_be_visible()
        shot(page, '60-portal-parceiros')
        page.get_by_role('button', name='Publicar anúncio').click()
        dlg = page.get_by_role('dialog')
        dlg.get_by_label('Seu nome').fill('Vinicius')
        dlg.get_by_label('WhatsApp com DDD').fill('(45) 99808-2917')
        dlg.get_by_label('Recado (opcional)').fill('Procuro dupla de direita pro circuito')
        expect(dlg.get_by_role('button', name='Publicar')).to_be_disabled()
        dlg.get_by_text('Autorizo mostrar meu nome').click()
        shot(page, '61-portal-publicar-anuncio', full=False)
        dlg.get_by_role('button', name='Publicar').click()
        expect(page.get_by_text('Anúncio publicado')).to_be_visible()
        expect(page.get_by_role('button', name=re.compile('Já encontrei'))).to_be_visible()
        page.get_by_role('button', name='Avançado').click()
        expect(page.get_by_text('Marcos e Leo')).to_be_visible()
        expect(page.get_by_text('Thiago')).to_have_count(0)
        page.get_by_role('button', name='Avançado').click()
        page.get_by_role('button', name=re.compile('Já encontrei')).click()
        expect(page.get_by_text('Anúncio tirado do mural')).to_be_visible()
    step('portal: mural de parceiros (publicar, filtrar, encerrar)', partners_portal)

    def waitlist_join():
        page.goto(f'{BASE}/reservar?data={tomorrow}')
        court = page.get_by_role('region', name='Quadra 1')
        busy = court.get_by_role('button', name=re.compile('19:00 ocupado'))
        expect(busy).to_be_visible()
        shot(page, '62-portal-horario-ocupado-fila')
        busy.click()
        dlg = page.get_by_role('dialog')
        dlg.get_by_label('Nome').fill('Marina Teste')
        dlg.get_by_label('WhatsApp com DDD').fill('(45) 99911-4455')
        dlg.get_by_role('button', name='Entrar na lista de espera').click()
        expect(page.get_by_role('heading', name='Pronto, você entrou na fila')).to_be_visible()
        expect(page.get_by_text('3º')).to_be_visible()
        code['url'] = page.url
        shot(page, '63-portal-na-fila')
    step('portal: entrar na lista de espera (3º da fila)', waitlist_join)

    def admin_login():
        page.goto(f'{BASE}/painel/login')
        page.get_by_label('E-mail').fill('admin@arena.local')
        page.get_by_label('Senha').fill('admin12345')
        page.get_by_role('button', name='Entrar').click()
        page.wait_for_url(re.compile(r'/painel$'))
    step('painel: login', admin_login)

    def cash_today():
        page.goto(f'{BASE}/painel/caixa')
        expect(page.get_by_text('Caixa aberto')).to_be_visible()
        expect(page.get_by_text('Gelo e copos')).to_be_visible()
        shot(page, '64-painel-caixa-hoje')
        page.get_by_role('button', name='Novo lançamento').click()
        dlg = page.get_by_role('dialog')
        dlg.get_by_label('Valor (R$)').fill('250,00')
        dlg.get_by_label('Descrição').fill('Mensalidade turma quinta - Pedro')
        shot(page, '65-painel-novo-lancamento', full=False)
        dlg.get_by_role('button', name='Lançar entrada').click()
        expect(page.get_by_text('Entrada lançada')).to_be_visible()
        expect(page.get_by_text('Mensalidade turma quinta - Pedro')).to_be_visible()
    step('painel: caixa do dia e lançamento', cash_today)

    def receive():
        rec = page.get_by_role('region', name=re.compile('A receber')).or_(page.locator('section:has(#receber)'))
        rec.get_by_role('button', name='Receber').first.click()
        dlg = page.get_by_role('dialog')
        dlg.get_by_label('Forma de pagamento').select_option('DINHEIRO')
        dlg.get_by_role('button', name=re.compile('Receber R\\$')).click()
        expect(page.get_by_text('Recebimento registrado')).to_be_visible()
    step('painel: receber pendência pelo caixa', receive)

    def close_cash():
        page.get_by_role('button', name=re.compile('Fechar caixa de hoje')).click()
        dlg = page.get_by_role('dialog')
        dlg.get_by_label('Quanto tem na gaveta (R$)').fill('100,00')
        expect(dlg.get_by_text(re.compile('Sobrando|Faltando|bateu'))).to_be_visible()
        shot(page, '66-painel-fechar-caixa', full=False)
        dlg.get_by_role('button', name='Fechar caixa').click()
        expect(page.get_by_text('Caixa fechado').first).to_be_visible()
        shot(page, '67-painel-caixa-fechado')
        with page.expect_download() as dl:
            page.get_by_role('button', name='Exportar Excel').click()
        dl.value.save_as(f'{SHOTS}/caixa.xlsx')
        page.get_by_role('button', name='Últimos 7 dias').click()
        expect(page.get_by_role('heading', name='Dia a dia')).to_be_visible()
        shot(page, '68-painel-caixa-7-dias')
    step('painel: fechar caixa, exportar Excel e relatório de 7 dias', close_cash)

    def agenda_waitlist():
        page.goto(f'{BASE}/painel/agenda')
        page.get_by_label('Próximo dia').click()
        slot = page.get_by_role('region', name='Quadra 1').get_by_role('button', name=re.compile('19:00'))
        expect(slot.get_by_title('Pessoas na lista de espera deste horário')).to_have_text('3')
        shot(page, '69-painel-agenda-com-fila', full=False)
        slot.click()
        dlg = page.get_by_role('dialog')
        dlg.get_by_role('button', name='Cancelar reserva').click()
        expect(page.get_by_text('Horário liberou:')).to_be_visible()
        page.get_by_role('link', name=re.compile('Horário liberou')).click()
        expect(page.get_by_role('heading', name='Lista de espera')).to_be_visible()
        expect(page.get_by_role('link', name='Avisar')).to_have_count(3)
        shot(page, '70-painel-lista-de-espera')
        page.get_by_role('button', name='Já avisei').first.click()
        expect(page.get_by_text('Marcado como avisado')).to_be_visible()
    step('painel: agenda mostra fila; cancelar libera e a fila é avisada', agenda_waitlist)

    def client_sees_freed():
        page.goto(code['url'])
        expect(page.get_by_role('heading', name='O horário liberou!')).to_be_visible()
        shot(page, '71-portal-horario-liberou')
        page.get_by_role('link', name='Reservar agora').click()
        expect(page.get_by_role('region', name='Quadra 1').get_by_role('button', name=re.compile('^19:00'))).to_be_visible()
    step('portal: cliente da fila vê que o horário liberou', client_sees_freed)

    def booking_pay_method():
        page.goto(f'{BASE}/painel/agenda')
        slot = page.get_by_role('region', name='Quadra 1').get_by_role('button', name=re.compile('Livre')).first
        slot.click()
        dlg = page.get_by_role('dialog')
        dlg.get_by_label('Nome').first.fill('Cliente Balcão')
        dlg.get_by_text('Já está pago').click()
        dlg.get_by_label('Forma de pagamento').select_option('CARTAO_DEBITO')
        dlg.get_by_role('button', name=re.compile('Reservar|Criar|Salvar')).last.click()
        page.wait_for_timeout(700)
        page.goto(f'{BASE}/painel/caixa')
        expect(page.get_by_text(re.compile('Reserva Quadra 1 .* Cliente Balcão'))).to_be_visible()
    step('painel: reserva paga no balcão entra no caixa com a forma de pagamento', booking_pay_method)

    def partners_admin():
        page.goto(f'{BASE}/painel/parceiros')
        expect(page.get_by_text('Camila')).to_be_visible()
        shot(page, '72-painel-mural-parceiros')
        page.get_by_role('button', name='Remover anúncio de Camila').click()
        expect(page.get_by_text('Anúncio removido')).to_be_visible()
    step('painel: moderar mural', partners_admin)

    m = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='pt-BR')
    mp = m.new_page()
    watch(mp, 'celular')

    def mobile():
        mp.goto(f'{BASE}/parceiros?arena=sandwinner')
        expect(mp.get_by_text('Thiago')).to_be_visible()
        shot(mp, '73-celular-parceiros', full=False)
        mp.goto(f'{BASE}/painel/login')
        mp.get_by_label('E-mail').fill('atendimento@arena.local')
        mp.get_by_label('Senha').fill('admin12345')
        mp.get_by_role('button', name='Entrar').click()
        mp.wait_for_url(re.compile(r'/painel$'))
        mp.goto(f'{BASE}/painel/caixa')
        expect(mp.get_by_role('heading', name='Caixa e relatórios')).to_be_visible()
        shot(mp, '74-celular-caixa-atendente', full=False)
    step('celular: mural e caixa do atendente', mobile)

    browser.close()

for s, n in results:
    print(f'{s:6} {n}')
print('\nERROS NO NAVEGADOR:' if errors else '\nsem erros no navegador')
for e in dict.fromkeys(errors):
    print(' ', e[:300])
sys.exit(1 if any(s != 'ok' for s, _ in results) else 0)
