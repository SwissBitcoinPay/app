import type { Translations } from "./fr";

const pt: Translations = {
  common: {
    // Before a brand's logo ("Powered by sattle.me", "Powered by Mt Pelerin").
    poweredBy: "Powered by",
    back: "Voltar",
    continue: "Continuar",
    cancel: "Cancelar",
    startCharging: "Começar a receber",
    version: "Versão {{version}}"
  },
  welcome: {
    headline: "Pagamentos em <accent>bitcoin</accent>.",
    lead: "Ponto de venda, faturas e cartões NFC.",
    guarantees: {
      nonCustodial: "Sem custódia",
      noKyc: "Sem identificação KYC",
      oneMinute: "Em 1 minuto"
    },
    createAccount: "Criar a minha conta",
    login: "Iniciar sessão",
    joinInvitation: "Juntar-se por convite",
    alreadyHave: "Já tenho",
    have: {
      account: "Uma conta sattle.me",
      invitation: "Um convite",
      boltCard: "Um BoltCard"
    },
    manageBoltCard: "Gerir o meu BoltCard",
    boltCardApp: {
      computer:
        "Um computador não lê cartões NFC. Descarregue a app sattle.me no telemóvel: aí criará a sua conta e depois aproximará o cartão do telemóvel para o programar.",
      device:
        "Este dispositivo não lê cartões NFC. Descarregue a app sattle.me no telemóvel: aí criará a sua conta e depois aproximará o cartão do telemóvel para o programar.",
      browser:
        "Um navegador não consegue programar um cartão. Abra ou instale a app sattle.me neste telemóvel: aí criará a sua conta e depois aproximará o cartão do telemóvel para o programar.",
      iphone: "iPhone",
      android: "Android",
      codeIphone: "Código QR da app sattle.me na App Store",
      codeAndroid: "Código QR da app sattle.me no Google Play",
      scan: "Digitalize o código do seu telemóvel com a câmara dele."
    },
    terms: "Ao continuar, aceita as <link>condições gerais</link>."
  },
  legal: {
    terms: "Condições gerais",
    privacy: "Política de privacidade"
  },
  account: {
    passkeyWarning:
      "A sua passkey é a chave da sua carteira: apagá-la pode tornar os seus fundos inacessíveis.",
    progress: {
      creating: "A criar a sua passkey…",
      signingIn: "A iniciar sessão com a sua passkey…",
      preparing: "A preparar a sua conta…",
      restoring: "A recuperar as suas definições…",
      terminal: "A preparar o seu ponto de venda…"
    },
    cancelled: {
      title: "Passkey cancelada",
      body: "Toque novamente no botão para tentar outra vez."
    },
    errors: {
      recoveryOverdue: "Recebimentos suspensos: verifique as suas 12 palavras.",
      rescueClosed:
        "O modo de socorro fechou-se: nada foi enviado. Abra-o novamente com as suas 12 palavras.",
      unsupported:
        "Este dispositivo ou navegador não pode usar uma passkey sattle.me. Use um navegador recente ou a app no iPhone, iPad ou Android.",
      prfUnsupported:
        "O seu gestor de palavras-passe não é compatível com a sattle.me: use a app Palavras-passe da Apple, o Gestor de Palavras-passe da Google ou uma chave de segurança.",
      prfUnsupportedIos:
        "O seu gestor de palavras-passe não é compatível com a sattle.me: use a app Palavras-passe da Apple.",
      prfUnsupportedAndroid:
        "O seu gestor de palavras-passe não é compatível com a sattle.me: use o Gestor de Palavras-passe da Google ou uma chave de segurança.",
      notAssociated:
        "As passkeys ainda não estão ativadas nesta versão da app. Tente novamente mais tarde.",
      notConfigured: "Esta versão da app não está configurada para abrir uma carteira.",
      cancelled: "Passkey cancelada. Toque novamente no botão para tentar outra vez.",
      timedOut:
        "Tempo esgotado. Tente novamente e confirme com o rosto, a impressão digital ou o código do dispositivo.",
      noCredential:
        "Nenhuma passkey sattle.me foi proposta neste dispositivo. Verifique se as suas passkeys estão sincronizadas neste dispositivo.",
      noCredentialAndroid:
        "Nenhuma passkey sattle.me foi proposta neste dispositivo. Verifique se o seu gestor de palavras-passe está ativado nas definições do telefone e não está limitado pela poupança de bateria.",
      alreadyExists: "Já existe uma passkey neste dispositivo: use «$t(welcome.login)».",
      createdNotDerived:
        "A sua passkey foi criada, mas não foi possível abrir a sua carteira. Toque em «$t(welcome.createAccount)» para concluir com esta passkey.",
      createdUnusable: "Gestor de palavras-passe não compatível",
      noProvider: "Nenhum gestor de palavras-passe pronto",
      connectFailed:
        "Não foi possível abrir a sua carteira. Verifique a ligação à internet e tente novamente.",
      settingsTooNew:
        "As suas definições foram guardadas por uma versão mais recente da app. Atualize a app e tente novamente.",
      notFound:
        "Não foi encontrada nenhuma conta com esta passkey nos relays Nostr deste dispositivo.",
      terminalFailed:
        "Não foi possível preparar o seu ponto de venda. Verifique a sua ligação à internet e tente novamente.",
      deviceFailed: "Não foi possível preparar a sua conta neste dispositivo. Tente novamente.",
      failed: "Ocorreu um erro. Tente novamente."
    },
    unusable: {
      ios: "Ative a app Palavras-passe da Apple em Definições > Geral > Preenchimento automático e palavras-passe e tente novamente, guardando lá a sua passkey.",
      android:
        "Tente novamente, guardando a sua passkey no Gestor de Palavras-passe da Google ou numa chave de segurança.",
      web: "Tente novamente, guardando a sua passkey na app Palavras-passe da Apple, no Gestor de Palavras-passe da Google ou numa chave de segurança.",
      passkey:
        "Pode eliminar a passkey <strong>{{passkey}}</strong> criada agora mesmo: não serve para nada."
    },
    noProvider: {
      android:
        "Ative o Gestor de Palavras-passe da Google nas definições do telefone, ou instale outro compatível, por exemplo o <strong>Proton Pass</strong>, e tente novamente.",
      securityKey:
        "Também pode usar uma chave de segurança: toque em «$t(welcome.createAccount)» e depois ligue-a ou segure-a contra a parte de trás do telefone."
    }
  },
  // A passkey on a security key, asked by the app itself (src/features/security-key/).
  securityKey: {
    title: "Chave de segurança",
    cancel: "Cancelar",
    close: "Fechar",
    connect: {
      plugged: "Permita que o sattle.me use a sua chave se o telefone pedir, e depois toque nela.",
      fallback: "Ligue a sua chave de segurança, ou segure-a contra a parte de trás do telefone.",
      noProvider: "$t(securityKey.connect.fallback)",
      noPasskey:
        "Se a sua passkey estiver numa chave de segurança, ligue-a ou segure-a contra a parte de trás do telefone."
    },
    notice: {
      keyMoved: "A chave afastou-se cedo demais: mantenha-a no lugar até ao fim.",
      uvInvalid: "Impressão digital não reconhecida: tente novamente.",
      noProvider:
        "Nenhum gestor de palavras-passe está pronto para guardar a sua passkey neste telefone.",
      noPasskey: "Este telefone não propõe nenhuma passkey sattle.me."
    },
    touch: "Toque na sua chave, ou coloque o dedo no seu sensor. Mantenha-a no lugar até ao fim.",
    pin: {
      body: "Introduza o PIN da sua chave, e depois toque nela novamente.",
      label: "PIN da chave",
      wrong: "PIN incorreto.",
      wrongRetries_one: "PIN incorreto: resta {{count}} tentativa antes de a chave ser bloqueada.",
      wrongRetries_other:
        "PIN incorreto: restam {{count}} tentativas antes de a chave ser bloqueada.",
      submit: "Confirmar"
    },
    choose: "Há várias contas sattle.me nesta chave. Qual abrir?",
    account: "Conta {{number}}",
    failed: {
      pinBlocked: "O PIN da sua chave está bloqueado: reponha a chave com a app do seu fabricante.",
      noUserVerification:
        "A sua chave não tem PIN nem impressão digital: defina um PIN com a app do seu fabricante, e tente novamente.",
      keyFull:
        "A sua chave já não tem espaço para uma passkey: elimine uma com a app do seu fabricante.",
      noCredential: "Nenhuma conta sattle.me nesta chave.",
      excluded: "Esta chave já tem uma passkey desta conta.",
      timedOut: "O tempo esgotou. Tente novamente, e toque na chave quando piscar.",
      prfUnsupported:
        "Esta chave não pode abrir uma carteira: precisa da extensão FIDO2 hmac-secret.",
      failed: "A chave não respondeu como esperado. Tente novamente.",
      code: "Código a enviar ao apoio"
    }
  },
  noAccount: {
    title: "Nenhuma conta encontrada",
    unreachableTitle: "Relays inacessíveis",
    answered: {
      all: "Nenhuma conta está associada a esta passkey nos relays Nostr abaixo.",
      some: "Nenhuma conta está associada a esta passkey nos relays Nostr abaixo que responderam. Outros não responderam: «$t(relays.test)» indica quais.",
      none: "Nenhum dos relays Nostr abaixo respondeu: não é possível saber se existe uma conta associada a esta passkey. Verifique a sua ligação à internet."
    },
    lead: "Escolheu relays personalizados para a sua conta? Adicione-os, guarde e depois toque em «$t(welcome.login)». Se tiver várias passkeys, verifique também se escolheu a correta.",
    copied:
      "Passkey copiada de outro gestor de palavras-passe? A cópia pode ter perdido o acesso à sua conta: inicie sessão com a passkey original ou abra a conta com as suas 12 palavras."
  },
  // "Stay informed": the phone's notifications asked once, after the setup.
  notificationsOffer: {
    title: "Mantenha-se informado",
    lead: "Permita as notificações: a sattle.me avisa-o das informações importantes, mesmo com a app fechada.",
    words: "As suas 12 palavras",
    wordsBody: "Um lembrete anual para as verificar, para a sua segurança.",
    cards: "Os seus cartões",
    cardsBody: "Os pagamentos com cartão que aguardam a sua aprovação.",
    note: "Nunca publicidade. Poderá mudar de ideias nas definições do telefone.",
    allow: "Permitir as notificações",
    later: "Agora não"
  },
  recoveryCheck: {
    reminders: {
      channel: "Frase de recuperação",
      startTitle: "É altura de verificar as suas 12 palavras",
      startBody:
        "Volte a escrevê-las na sattle.me nos próximos 30 dias para continuar a receber pagamentos.",
      weekTitle: "Os seus recebimentos serão suspensos dentro de 7 dias",
      eveTitle: "Os seus recebimentos serão suspensos amanhã",
      soonBody: "Verifique as suas 12 palavras na sattle.me para continuar a receber pagamentos.",
      dayTitle: "Os seus recebimentos estão suspensos",
      dayBody: "Verifique as suas 12 palavras na sattle.me para voltar a receber pagamentos."
    },
    banner: {
      due: "A sua chave de reserva não está verificada",
      daysLeft: "D−{{count}}",
      daysLeftLabel_one: "Falta {{count}} dia",
      daysLeftLabel_other: "Faltam {{count}} dias",
      overdue: "Recebimentos suspensos: verifique as suas 12 palavras",
      action: "Verificar as minhas 12 palavras"
    },
    title: "Verificar as suas 12 palavras",
    intro: {
      title: "Três casos em que só as suas 12 palavras ajudam",
      lost: "Telemóvel perdido ou roubado",
      passkey: "Passkey apagada",
      gone: "A sattle.me já não existe",
      lead: "Em cada um, as suas 12 palavras voltam a abrir a sua conta e os seus cartões. Sem elas, os fundos perdem-se.",
      key: "A passkey é a sua chave de todos os dias. As 12 palavras são a chave de reserva, guardada em casa: volte a escrevê-las a partir da sua folha.",
      due_one: "Falta {{count}} dia para o fazer.",
      due_other: "Faltam {{count}} dias para o fazer.",
      overdue:
        "Os seus recebimentos estão suspensos até esta verificação. Pode continuar a enviar pagamentos.",
      optional: "Por agora nada é devido: esta verificação é uma boa prática, não bloqueia nada.",
      scheduled:
        "A fazer antes de {{date}} para continuar a receber pagamentos. Feita hoje, o próximo prazo será daqui a um ano.",
      start: "Começar"
    },
    word: {
      progress: "Palavra {{index}} de 12",
      label: "Qual é a palavra {{index}}?",
      hint: "As palavras da lista que começam assim: nada diz qual é a certa.",
      unknown: "Esta palavra não está na lista: verifique como está escrita",
      next: "Palavra seguinte",
      previous: "Palavra anterior",
      check: "Verificar"
    },
    lost: "Já não as tenho",
    checking: "A verificar…",
    done: {
      title: "As suas 12 palavras estão verificadas",
      lead: "Guarde a sua folha num local seguro. A próxima verificação será daqui a um ano se a sua conta já tiver ultrapassado 100 CHF.",
      finish: "Concluído"
    },
    wrong: {
      title: "Estas palavras não correspondem",
      lead: "Pelo menos uma palavra está errada, ou duas estão trocadas. Pegue novamente na sua folha e recomece, ou mostre as suas 12 palavras.",
      again: "Recomeçar"
    },
    saveFailed:
      "As suas palavras estão certas, mas não foi possível guardar a verificação. Verifique a sua ligação à internet e tente novamente.",
    retry: "Tentar novamente"
  },
  rescue: {
    section: "Recuperação",
    entry: "Abrir com as minhas 12 palavras",
    entryLead:
      "Se a sua passkey deixar de funcionar, as suas 12 palavras de recuperação abrem a sua conta para enviar os fundos para outro lugar.",
    words: {
      title: "Abrir com as suas 12 palavras",
      lead: "Escreva a frase de recuperação da sua conta, pela ordem.",
      only: "Escreva estas palavras apenas na app sattle.me. Ninguém lhas pedirá, nem por e-mail, nem por mensagem, nem por telefone.",
      label: "As suas 12 palavras",
      count_one: "{{count}} palavra de 12",
      count_other: "{{count}} palavras de 12",
      unknown: "A palavra {{position}} não está na lista: verifique como está escrita",
      checksum:
        "Estas 12 palavras não formam uma frase válida: verifique cada uma delas e a sua ordem",
      valid: "Frase completa e válida",
      submit: "Abrir a minha conta",
      opening: "A abrir a sua conta…",
      note: "As suas palavras não são guardadas nem enviadas: são esquecidas assim que fechar este ecrã.",
      failed:
        "Não foi possível abrir a sua conta. Verifique a sua ligação à internet e tente novamente."
    },
    badge: "Modo de socorro",
    funds: {
      title: "Os seus fundos",
      lead: "Conta aberta com as suas 12 palavras. Envie os seus fundos para outra carteira e depois feche.",
      leadWalletOnly:
        "Nenhum relay deste dispositivo conhece a sua conta: só a sua carteira se abre. Para encontrar os seus cartões, feche e depois mude de relays em «$t(relays.advanced)».",
      wallet: "Carteira",
      card: "Cartão «{{name}}»",
      cardUnnamed: "Cartão sem nome",
      former: "Antiga carteira do cartão «{{name}}»",
      formerUnnamed: "Antiga carteira de um cartão",
      reading: "A ler…",
      unread: "Ainda não lido",
      empty: "Vazio",
      arriving: "{{amount}} a caminho",
      fees: "Comissão da sattle.me já descontada: {{amount}}",
      send: "Esvaziar",
      retry: "$t(wallet.retry)",
      cardsUnread:
        "Não foi possível ler os seus cartões numa maioria dos seus relays: alguns podem faltar. Tente novamente mais tarde.",
      cardsFailed:
        "Não foi possível ler os seus cartões. Verifique a sua ligação à internet e tente novamente.",
      export: "Exportar o histórico",
      close: "Fechar",
      closeNote:
        "Ao fechar, este dispositivo esquece as suas 12 palavras. Os seus fundos ficam onde estão."
    },
    drain: {
      title: "Esvaziar a carteira",
      intro:
        "Todo o saldo da carteira vai para um endereço lightning, bitcoin ou Spark: escreva-o, cole-o ou digitalize-o. As taxas são retiradas desse saldo.",
      introNoScan:
        "Todo o saldo da carteira vai para um endereço lightning, bitcoin ou Spark: escreva-o ou cole-o. As taxas são retiradas desse saldo.",
      total: "Saldo da carteira",
      feesAbove: "As taxas excedem o saldo da carteira a esta velocidade",
      empty: "Esta carteira não contém nada para enviar.",
      confirm: "Enviar tudo",
      done: "{{amount}} enviados: a carteira está vazia.",
      pending: "Envio de {{amount}} a caminho: chegará assim que for concluído.",
      failed: "O envio não foi concluído. Verifique o saldo da carteira e tente novamente."
    },
    closed: "O modo de socorro fechou-se: abra-o novamente com as suas 12 palavras.",
    idle: {
      title: "Fecho em {{seconds}} s",
      body: "Sem atividade, o modo de socorro fecha-se e esquece as suas 12 palavras.",
      closed:
        "O modo de socorro fechou-se após 5 minutos sem atividade: escreva novamente as suas 12 palavras para o reabrir."
    }
  },
  migration: {
    amount: "{{btc}} (cerca de {{fiat}})",
    entry: "Migrar de Swiss\u00a0Bitcoin\u00a0Pay",
    // Before the brand's wordmark (MigrateAccountEntry); `entry` is what screen readers say.
    entryLead: "Migrar de",
    // "What do you want to migrate?" (src/app/migration/choice.tsx).
    choice: {
      title: "O que quer migrar?",
      lead: "Escolha o que usava com a Swiss\u00a0Bitcoin\u00a0Pay.",
      merchant: {
        title: "Uma conta de comerciante",
        description: "Recebo pagamentos com a Swiss\u00a0Bitcoin\u00a0Pay"
      },
      card: {
        title: "Um cartão",
        description: "Pago com um cartão Swiss\u00a0Bitcoin\u00a0Pay"
      },
      both: {
        title: "Ambos",
        description: "Primeiro a minha conta, depois o meu cartão"
      }
    },
    home: {
      badge: "A Swiss\u00a0Bitcoin\u00a0Pay passa a ser sattle.me",
      title: "Olá, {{business}}",
      titleUnnamed: "Olá",
      titleManual: "Migrar a sua conta Swiss\u00a0Bitcoin\u00a0Pay",
      leadFound: "Encontrámos a sua conta. Tudo passa para a sattle.me:",
      leadPassword:
        "Encontrámos a sua conta. Para manter os seus pagamentos, a sua palavra-passe Swiss\u00a0Bitcoin\u00a0Pay, uma última vez:",
      leadManual:
        "Inicie sessão uma última vez na sua conta Swiss\u00a0Bitcoin\u00a0Pay: o seu negócio e os seus pagamentos passam para a sattle.me, que não tem palavra-passe.",
      payoutsReading: "A ler…",
      payoutsAfterPassword: "Após a sua palavra-passe",
      read: "Lido na sua conta Swiss\u00a0Bitcoin\u00a0Pay",
      money: "O seu dinheiro acompanha-o: é transferido para a sua nova conta.",
      retry: "Tentar novamente",
      migrate: "Migrar"
    },
    login: {
      email: "E-mail",
      password: "Palavra-passe",
      checking: "A ligar à sua antiga conta…",
      forgotten: "Esqueceu a palavra-passe?",
      changed: "Já escolhi uma nova palavra-passe",
      note: "A sua palavra-passe é usada uma única vez e nunca é guardada.",
      errors: {
        refused: "E-mail ou palavra-passe incorretos",
        unreachable: "A sua antiga conta não responde. Verifique a ligação e tente novamente.",
        blocked:
          "A Swiss\u00a0Bitcoin\u00a0Pay recusa a ligação a partir da sua rede. Tente a partir de outra rede (Wi-Fi, dados móveis, sem VPN), ou escreva-nos para {{email}}.",
        stopped:
          "Para não bloquear a sua antiga conta, deixámos de tentar com esta palavra-passe. Escolha uma nova: enviamos-lhe uma ligação por e-mail.",
        secondFactor:
          "A sua antiga conta pede um código de verificação, que a sattle.me não pode usar. Escreva-nos para {{email}}: ajudamos a atualizar a sua conta."
      }
    },
    forgot: {
      title: "Palavra-passe esquecida",
      lead: "Indique o e-mail da sua antiga conta Swiss\u00a0Bitcoin\u00a0Pay: enviamos-lhe uma ligação para escolher uma nova palavra-passe.",
      send: "Enviar a ligação",
      sending: "A enviar…",
      invalidEmail: "Este endereço de e-mail não é válido",
      failed: "Não foi possível pedir a ligação. Verifique a ligação à Internet e tente novamente.",
      sentTitle: "Verifique o seu e-mail",
      sent: "Se uma conta Swiss\u00a0Bitcoin\u00a0Pay usa {{email}}, acabou de lhe ser enviado um e-mail. Abra a ligação nele para escolher uma nova palavra-passe.",
      sentNote:
        "A ligação é válida durante 15 minutos. Não recebeu nada? Veja na pasta de spam, ou volte atrás para a pedir de novo.",
      choose: "Escolher uma nova palavra-passe"
    },
    password: {
      title: "Nova palavra-passe",
      lead: "Escolha a nova palavra-passe da sua antiga conta Swiss\u00a0Bitcoin\u00a0Pay.",
      label: "Nova palavra-passe",
      rules: {
        length: "Pelo menos 8 caracteres",
        letter: "Pelo menos uma letra",
        digit: "Pelo menos um algarismo"
      },
      met: "cumprido",
      unmet: "ainda não",
      save: "Guardar",
      saving: "A guardar…",
      rejected: "Esta palavra-passe não é aceite: verifique as regras abaixo",
      failed: "Não foi possível alterar a palavra-passe. Verifique a ligação e tente novamente.",
      expired:
        "Esta ligação já não é válida: já foi usada, ou os seus 15 minutos passaram. Peça uma nova.",
      again: "Receber uma nova ligação",
      doneTitle: "Palavra-passe alterada",
      done: "A sua nova palavra-passe está guardada. Inicie sessão com ela para atualizar a sua conta."
    },
    confirm: {
      currency: "Moeda",
      payouts: "Pagamentos",
      payoutsToChoose: "A escolher depois de criar a conta",
      split: "{{bitcoin}} bitcoin · {{bank}} banco",
      allBitcoin: "{{percent}} bitcoin",
      bank: "Conta bancária",
      holder: "Titular",
      freeze:
        "Quando a sua conta sattle.me for criada, a sua antiga conta deixa de receber pagamentos. Os sats que lhe deve são enviados de imediato por Lightning para a sua conta sattle.me, ou o mais tardar às 0:00\u00a0UTC se o envio não for logo concluído.",
      notMine: "Não é a minha conta",
      migratedTitle: "Conta já atualizada",
      migrated:
        "«{{business}}» passou para a sattle.me a {{date}}. Abra a sua conta sattle.me com a respetiva passkey.",
      logIn: "Iniciar sessão"
    },
    freeze: {
      settingTitle: "Antiga conta Swiss\u00a0Bitcoin\u00a0Pay",
      settingDescription:
        "Não foi possível congelar a sua antiga conta no fim da atualização: ainda recebe pagamentos, e o seu saldo não é pago na sattle.me. Congele-a agora.",
      settingLead:
        "Inicie sessão uma última vez na sua antiga conta Swiss\u00a0Bitcoin\u00a0Pay: é congelada, e os sats que lhe deve são enviados de imediato por Lightning para a sua conta sattle.me, ou o mais tardar às 0:00\u00a0UTC.",
      settingStart: "Congelar a minha antiga conta",
      running: "A fechar a sua antiga conta…",
      done: "A sua antiga conta Swiss\u00a0Bitcoin\u00a0Pay está congelada: já não recebe pagamentos. Fundos transferidos para a sua nova carteira sattle.me.",
      doneNone:
        "A sua antiga conta Swiss\u00a0Bitcoin\u00a0Pay está congelada: já não recebe pagamentos. Não há saldo a transferir.",
      donePending:
        "A sua antiga conta Swiss\u00a0Bitcoin\u00a0Pay está congelada: já não recebe pagamentos. Os fundos serão transferidos para a sua nova carteira sattle.me o mais tardar às 0:00\u00a0UTC.",
      conflict:
        "A sua antiga conta já tinha sido atualizada para outra conta sattle.me: é lá que o seu dinheiro é pago. Se não foi você, escreva-nos para {{email}}.",
      rejected:
        "Não foi possível congelar a sua antiga conta. Escreva-nos para {{email}}: fazemo-lo consigo.",
      blocked:
        "Não foi possível congelar a sua antiga conta: ainda recebe pagamentos. A Swiss\u00a0Bitcoin\u00a0Pay recusa a ligação a partir da sua rede. Tente a partir de outra rede (Wi-Fi, dados móveis, sem VPN), ou escreva-nos para {{email}}.",
      failed:
        "Não foi possível congelar a sua antiga conta: ainda recebe pagamentos. Verifique a ligação e tente novamente.",
      lost: "Não foi possível congelar a sua antiga conta: ainda recebe pagamentos. Escreva-nos para {{email}}: fazemo-lo consigo."
    },
    transfer: {
      prompt: "Abrir a sua antiga carteira",
      running: "A transferir o seu dinheiro…",
      read_one: "{{formatted}} endereço lido.",
      read_other: "{{formatted}} endereços lidos.",
      runningLong: "Pode demorar alguns minutos. Mantenha a app aberta.",
      paused: "Retoma dentro de {{time}}",
      pausedBody:
        "O serviço que lê a sua antiga carteira está muito sobrecarregado. Nada foi enviado. Mantenha a app aberta: a leitura retoma sozinha.",
      silentBody:
        "O serviço que lê a sua antiga carteira não está a responder de momento. Mantenha a app aberta: volta a tentar sozinha.",
      retry: "Tentar novamente",
      sentTitle: "{{amount}} a caminho da sua nova conta",
      sent: "Vão aparecer em «$t(navigation.destinations.wallet)» quando a rede os confirmar, normalmente numa hora. Taxa de rede: {{fee}}.",
      more: "Mais {{amount}} estão a caminho da sua antiga conta: poderá transferi-los em «$t(navigation.destinations.wallet)» quando chegarem.",
      empty: "A sua antiga carteira está vazia: nada a transferir.",
      waiting:
        "{{amount}} estão a chegar à sua antiga conta: poderá transferi-los em «$t(navigation.destinations.wallet)» quando chegarem.",
      tooSmall:
        "A sua antiga carteira contém {{amount}}, menos do que as taxas para os transferir. Por agora ficam onde estão.",
      unreadable:
        "O seu telemóvel não conseguiu abrir a sua antiga carteira. Tente novamente ou escreva as suas 12 palavras.",
      failed: "Não foi possível fazer a transferência. Verifique a ligação e tente novamente.",
      failedExplorer:
        "O serviço que lê a sua antiga carteira está indisponível de momento. Nada foi enviado. Tente novamente dentro de alguns minutos.",
      failedUnconfirmed:
        "Não foi possível confirmar o envio do seu dinheiro. Tente novamente dentro de alguns minutos: se já tiver saído, a sua antiga carteira aparecerá vazia e o dinheiro chegará a «$t(navigation.destinations.wallet)».",
      sheetTitle: "Transferir a sua antiga carteira?",
      from: "De",
      fromName: "Carteira Swiss Bitcoin Pay",
      fromCaption: "12 palavras, neste telemóvel",
      to: "Para",
      toName: "A sua carteira sattle.me",
      amountLabel: "Montante",
      amountUnknown: "Lido no momento da transferência",
      sats: "{{sats}} sats",
      fiat: "cerca de {{fiat}}",
      eraseNote:
        "Depois, as 12 palavras são apagadas da memória deste telemóvel, com ou sem transferência.",
      start: "Transferir",
      skip: "Não transferir",
      skipTitle: "Apagar sem transferir?",
      skipBody:
        "As 12 palavras da sua carteira Swiss Bitcoin Pay vão ser apagadas da memória do seu telemóvel. Os {{amount}} que contém só poderão ser recuperados com as suas 12 palavras anotadas em papel.",
      skipBodyUnknown:
        "As 12 palavras da sua carteira Swiss Bitcoin Pay vão ser apagadas da memória do seu telemóvel. O que contém só poderá ser recuperado com as suas 12 palavras anotadas em papel.",
      skipConfirm: "Tenho as 12 palavras,\napagar sem transferir",
      erased: "As 12 palavras foram apagadas deste telemóvel.",
      tooSmallErased:
        "A sua antiga carteira contém {{amount}}, menos do que as taxas para a transferir: fica onde está.",
      skipped:
        "As 12 palavras foram apagadas deste telemóvel, sem transferência. Com as suas 12 palavras anotadas em papel pode transferir o que contém.",
      eraseFailed: "Não foi possível apagar as 12 palavras deste telemóvel. Tente novamente.",
      fromCaptionBrowser: "Guardada neste navegador",
      passwordLead: "A sua palavra-passe atual não abre esta carteira.",
      passwordHint: "A da sua conta Swiss Bitcoin Pay no momento em que criou esta carteira.",
      passwordWrong: "Palavra-passe incorreta: nada foi enviado",
      declineTitle: "Não transferir?",
      declineBody:
        "Os {{amount}} ficam na sua antiga carteira Swiss Bitcoin Pay. Poderá transferi-los mais tarde com as suas 12 palavras, aqui ou em qualquer carteira bitcoin padrão.",
      declineBodyUnknown:
        "O que contém fica na sua antiga carteira Swiss Bitcoin Pay. Poderá transferi-lo mais tarde com as suas 12 palavras, aqui ou em qualquer carteira bitcoin padrão."
    },
    done: {
      addCard: "Adicionar o meu cartão",
      title: "A sua conta está atualizada",
      todoTitle: "Ainda por fazer, se se aplicar a si",
      employees: "Volte a convidar os seus funcionários",
      shop: "Migre a integração da sua loja online",
      changes: "O que muda",
      words:
        "Restam {{amount}} na sua antiga carteira Swiss\u00a0Bitcoin\u00a0Pay. Transfira-os com as 12 palavras anotadas na sua criação.",
      wordsUnknown:
        "Não foi possível verificar a sua antiga carteira Swiss\u00a0Bitcoin\u00a0Pay: pode ainda conter dinheiro. Transfira-o com as 12 palavras anotadas na sua criação.",
      checking: "A verificar a sua antiga carteira…",
      titleRunning: "A atualizar a sua conta",
      lead: "Normalmente alguns segundos.",
      // The steps of the migration's end (MigrationTimeline, end-steps.tsx).
      steps: {
        account: "Conta sattle.me criada",
        accountCaption: "«{{business}}» está pronto para receber pagamentos.",
        frozen: "Antiga conta congelada",
        frozenSent:
          "Já não recebe pagamentos. Fundos transferidos para a sua nova carteira sattle.me.",
        frozenNone: "Já não recebe pagamentos. Não há saldo a transferir.",
        frozenPending:
          "Já não recebe pagamentos. Os fundos serão transferidos para a sua nova carteira sattle.me o mais tardar às 0:00\u00a0UTC.",
        migratedElsewhere: "Antiga conta já atualizada",
        notFrozen: "Antiga conta não congelada",
        history: "Cópia do seu histórico",
        historyWaiting: "Assim que a sua antiga conta estiver congelada.",
        historyRunning: "A copiar o seu histórico…",
        historyRead_one: "{{formatted}} movimento lido",
        historyRead_other: "{{formatted}} movimentos lidos",
        historyWritten_one: "{{copied}}\u00a0/\u00a0{{total}} movimento",
        historyWritten_other: "{{copied}}\u00a0/\u00a0{{total}} movimentos",
        historyCopied: "Histórico copiado",
        historyCopiedCaption_one:
          "{{formatted}} movimento, visível em «$t(navigation.destinations.wallet)».",
        historyCopiedCaption_other:
          "{{formatted}} movimentos, visíveis em «$t(navigation.destinations.wallet)».",
        historyEmpty: "Nenhum movimento a copiar.",
        historyNotCopied: "Histórico não copiado",
        wallet: "Antiga carteira"
      }
    },
    // The release of the v2 IBAN at the bank step (src/features/migration/bank-release.ts).
    bankRelease: {
      checking: "A verificar a sua antiga conta…",
      busy: "A sua antiga conta está a terminar uma operação. Tente novamente dentro de alguns minutos.",
      failed:
        "Não foi possível verificar a sua antiga conta. Verifique a sua ligação e tente novamente.",
      passwordLead: "Para libertar o seu IBAN, inicie sessão uma última vez na sua antiga conta.",
      transferTitle: "O seu antigo saldo está <accent>a caminho</accent>",
      lead: "Pode começar já a receber em bitcoin.",
      frozenDetail: "já não recebe",
      transfer: "Transferência de {{amount}}",
      transferUnknown: "Transferência do seu antigo saldo",
      transferDetail: "em curso",
      bank: "Conta bancária",
      bankFrom: "a partir de {{date}}",
      message:
        "O seu anterior saldo Swiss\u00a0Bitcoin\u00a0Pay de {{amount}} está a ser transferido para o seu IBAN terminado em {{last4}}. Pode começar já a receber em bitcoin. Volte a partir de {{date}} para configurar a sua conta bancária.",
      messageNoAmount:
        "O seu anterior saldo Swiss\u00a0Bitcoin\u00a0Pay está a ser transferido para o seu IBAN terminado em {{last4}}. Pode começar já a receber em bitcoin. Volte a partir de {{date}} para configurar a sua conta bancária.",
      startBitcoin: "Começar em bitcoin",
      supportTitle: "A sua antiga conta precisa de uma <accent>verificação</accent>",
      supportCallout: "Contacte o apoio",
      supportBody:
        "A nossa equipa tem de verificar a sua antiga conta Swiss\u00a0Bitcoin\u00a0Pay antes de poder configurar a sua conta bancária.",
      doneTitle: "Conta bancária a partir de {{date}}",
      doneTransfer:
        "O seu anterior saldo de {{amount}} está a caminho do seu IBAN terminado em {{last4}}.",
      doneTransferNoAmount:
        "O seu anterior saldo está a caminho do seu IBAN terminado em {{last4}}.",
      doneConfigure:
        "Configure a sua conta bancária a partir de {{date}}, em $t(navigation.destinations.settings) › $t(settings.split).",
      reminder: "A sua conta bancária poderá ser configurada a partir de {{date}}.",
      reminderDue: "Já pode configurar a sua conta bancária.",
      configure: "Configurar",
      hide: "Ocultar",
      ibanFrom: "O seu IBAN estará disponível a partir de {{date}}."
    },
    changes: {
      title: "O que muda",
      lead: "Assim que a sua conta sattle.me é criada:",
      frozen:
        "Depois de congelada, a sua antiga conta Swiss\u00a0Bitcoin\u00a0Pay já não recebe nenhum pagamento, nem na caixa, nem online, nem no seu endereço Lightning.",
      items: {
        employees: {
          title: "Volte a convidar os seus funcionários",
          caption:
            "Os dispositivos deles já não recebem pagamentos na antiga conta. Convide-os em «$t(navigation.destinations.employees)»: digitalizam o seu código e recebem por si. Um dispositivo demasiado antigo para a sattle.me já não pode receber pagamentos."
        },
        shop: {
          title: "Migre a integração da sua loja online",
          caption:
            "A sua loja online já não recebe pagamentos na antiga conta. Crie uma integração em «$t(navigation.destinations.integrations)» e dê a chave dela à pessoa que gere o seu site."
        },
        limits: {
          title: "Sem mais limites",
          caption:
            "Graças à atualização sattle.me 3.0.0, deixa de haver limites ou restrições ligados à verificação de identidade."
        },
        money: {
          title: "O seu dinheiro acompanha-o",
          caption:
            "Os sats que a antiga conta lhe deve são enviados por Lightning para a sua conta sattle.me com a atualização, sejam quais forem as suas antigas definições; se o envio não for concluído, é repetido todas as noites às 0:00\u00a0UTC. Os que ainda chegarem depois seguem assim que forem liquidados. As transferências bancárias já em curso fazem-se como habitualmente."
        },
        cards: {
          title: "Transfira os seus cartões",
          caption:
            "Aproxime cada cartão Swiss\u00a0Bitcoin\u00a0Pay em «$t(navigation.destinations.cards)» para transferir o seu saldo. Um cartão ainda não transferido funciona até {{cardEnd}}."
        },
        history: {
          title: "O seu histórico é copiado",
          caption:
            "As suas vendas, levantamentos e comissões são copiados para «$t(navigation.destinations.wallet)», a título informativo. Estão nas suas exportações CSV e PDF. O histórico da sua antiga conta continua disponível para consulta e exportação em dashboard.swiss-bitcoin-pay.ch até {{merchantEnd}}."
        }
      }
    },
    // The copy of the v2 account's history (src/features/migration/history-import.ts).
    history: {
      running: "A copiar o seu histórico Swiss\u00a0Bitcoin\u00a0Pay em segundo plano…",
      // While reading the v2 server (its pages tell no total), then writing to the relays.
      reading_one:
        "A ler o seu histórico Swiss\u00a0Bitcoin\u00a0Pay: {{formatted}} movimento lido…",
      reading_other:
        "A ler o seu histórico Swiss\u00a0Bitcoin\u00a0Pay: {{formatted}} movimentos lidos…",
      writing_one:
        "A copiar o seu histórico Swiss\u00a0Bitcoin\u00a0Pay: {{copied}}\u00a0/\u00a0{{total}} movimento…",
      writing_other:
        "A copiar o seu histórico Swiss\u00a0Bitcoin\u00a0Pay: {{copied}}\u00a0/\u00a0{{total}} movimentos…",
      done_one:
        "O seu histórico foi copiado: {{formatted}} movimento, visível em «$t(navigation.destinations.wallet)».",
      done_other:
        "O seu histórico foi copiado: {{formatted}} movimentos, visíveis em «$t(navigation.destinations.wallet)».",
      failed:
        "A cópia do seu histórico não foi concluída. Volte a iniciá-la em «$t(settings.title)», secção «$t(settings.groups.account)».",
      settingTitle: "Histórico Swiss\u00a0Bitcoin\u00a0Pay",
      settingDescription:
        "Copie para o sattle.me as vendas, levantamentos e comissões da sua antiga conta, a título informativo. Possível até {{date}}.",
      start: "Importar o meu histórico",
      lead: "Inicie sessão uma última vez na sua antiga conta Swiss\u00a0Bitcoin\u00a0Pay: o seu histórico é copiado em segundo plano.",
      note: "A sua palavra-passe serve uma única vez e nunca é guardada.",
      errors: {
        secondFactor:
          "A sua antiga conta pede um código de verificação que o sattle.me não pode usar. Contacte o suporte.",
        stopped:
          "Para não bloquear a sua antiga conta, deixámos de tentar. Verifique a sua palavra-passe antes de tentar novamente mais tarde.",
        unreachable: "A sua antiga conta não responde. Verifique a sua ligação e tente novamente."
      }
    },
    words: {
      open: "Escrever as minhas 12 palavras",
      title: "A sua antiga carteira",
      lead: "Escreva por ordem as 12 palavras anotadas na criação da sua carteira na app Swiss Bitcoin Pay. O seu dinheiro será transferido para a sua conta sattle.me.",
      only: "Apenas estas 12 palavras: nunca escreva aqui as de outra carteira (Ledger, Trezor, BitBox ou outra).",
      label: "As suas 12 palavras",
      invalid: "Estas palavras não formam uma carteira: verifique cada uma delas e a sua ordem",
      mismatch:
        "Estas palavras não são as da sua carteira Swiss\u00a0Bitcoin\u00a0Pay: verifique cada uma delas e a sua ordem e escreva-as novamente",
      unused:
        "Estas palavras não correspondem a nenhuma carteira que alguma vez tenha recebido dinheiro: verifique cada uma delas e a sua ordem e escreva-as novamente",
      submit: "Transferir",
      done: "Concluído",
      note: "As suas palavras servem uma única vez e nunca são guardadas."
    },
    employee: {
      title: "A Swiss Bitcoin Pay passa a ser sattle.me",
      lead: "Este dispositivo recebia pagamentos para um negócio. Para continuar, peça ao responsável que o volte a convidar a partir da sattle.me e depois leia o código dele.",
      leadBusiness:
        "Este dispositivo recebia pagamentos para «{{business}}». Para continuar, peça ao responsável que o volte a convidar a partir da sattle.me e depois leia o código dele.",
      join: "Ler o convite",
      owner: "Sou o responsável por este negócio",
      other: "Outras opções",
      otherWalletTitle: "Há uma carteira antiga neste dispositivo",
      otherWalletBody:
        "Uma carteira Swiss Bitcoin Pay criada neste dispositivo continua guardada nele. Se continuar, terá de introduzir as suas 12 palavras para transferir o seu dinheiro. Se é o responsável por este negócio, escolha antes «$t(migration.employee.owner)»."
    },
    wallet: {
      unchecked:
        "A sua antiga carteira Swiss Bitcoin Pay está neste telemóvel. Verifique se ainda há dinheiro para transferir.",
      check: "Verificar e transferir",
      funds: "Restam {{amount}} na sua antiga conta, para transferir para aqui.",
      transfer: "Transferir",
      incoming:
        "{{amount}} estão a chegar à sua antiga conta: poderá transferi-los quando chegarem."
    }
  },
  split: {
    title: "Como quer ser pago?",
    description:
      "A app vende esta parte do que recebe quando a desbloqueia. Pode alterá-la a qualquer momento.",
    bitcoin: "Bitcoin",
    freeUntil: "Grátis até {{date}}",
    sattleFee: "Comissão da sattle.me",
    sattleFeeScope: "Sobre os {{bitcoin}} mantidos em bitcoin",
    conversionFee: "Comissão da Mt Pelerin",
    conversionFeeScope: "Sobre os {{fiat}} convertidos em {{currency}}",
    transferNote:
      "Transferência grátis a partir de {{threshold}}. Abaixo disso, as suas vendas são agrupadas até o atingirem, ou transferidas de imediato por {{fee}}.",
    waivedRate: "{{free}} em vez de {{fee}}",
    feeRange: "{{min}} a {{max}}",
    sliderLabel: "Parte em bitcoin",
    sliderValue: "{{bitcoin}} em bitcoin, {{fiat}} em {{currency}}",
    currencyButton: "Moeda da transferência: {{currency}}"
  },
  bank: {
    currentAccount: "A conta guardada",
    currentAccountSub: "Na Mt Pelerin, nesta moeda",
    editAccount: "Editar esta conta",
    title:
      "Para onde transferir os <accent>{{percent}}</accent> convertidos em <accent>{{currency}}</accent>?",
    transferSchedule: "As suas vendas são transferidas para lá, agrupadas numa transferência.",
    editableLater: "Pode alterar estes dados nas definições.",
    country: "País de residência",
    iban: "IBAN",
    ibanInvalid: "Verifique o IBAN",
    holderKind: "O titular é",
    person: "Uma pessoa",
    company: "Uma empresa",
    companyName: "Denominação social",
    firstname: "Nome próprio",
    lastname: "Apelido",
    address: "Morada",
    addressPlaceholder: "Rua e número",
    postalCode: "Código postal",
    postalCodePlaceholder: "1003",
    city: "Localidade",
    cityPlaceholder: "Lausanne",
    mtPelerin: {
      sheetTitle: "Conta Mt Pelerin",
      lead: "Esta parte é vendida ao nosso parceiro Mt Pelerin, intermediário financeiro suíço, que transfere o montante para a sua conta bancária.",
      accountTitle: "A sua conta no nosso parceiro",
      accountSms: "O seu número de telemóvel e um código recebido por SMS, depois o seu e-mail",
      bankTitle: "A sua conta bancária",
      bankSub: "Registada no nosso parceiro, que lhe transfere para lá as suas vendas",
      saleTitle: "Uma venda automática",
      saleSub:
        "A app vende esta parte quando a desbloqueia, sem outra confirmação. Antes da primeira venda, a app verifica a sua carteira com a respetiva assinatura, sem pagar nada",
      connected: "Conta Mt Pelerin ligada: esta conta bancária será registada lá",
      create: "Criar a minha conta Mt Pelerin",
      existing: "Já tenho uma conta Mt Pelerin",
      createTitle: "Criar a sua conta",
      createLeadSms:
        "Com o seu número de telemóvel, depois o seu e-mail. Uma conta já aberta com este número é retomada.",
      existingTitle: "Ligar a sua conta",
      existingLeadSms: "Com o número de telemóvel da sua conta."
    }
  },
  setup: {
    title: "A configurar a sua conta…",
    description:
      "A preparar o seu endereço Lightning e o seu ponto de venda. Pode demorar alguns instantes.",
    cardDescription: "A preparar a sua conta neste dispositivo. Demora apenas um instante.",
    failedTitle: "Configuração interrompida",
    retry: "Tentar novamente"
  },
  appStores: {
    googlePlay: "Instalar a app no Google Play",
    appStore: "Instalar a app na App Store"
  },
  install: {
    banner: {
      name: "sattle.me",
      iphone: "A app para iPhone, na App Store",
      ipad: "A app para iPad, na App Store",
      android: "A app para Android, no Google Play",
      computer: "Numa janela própria, como uma app",
      get: "Obter",
      install: "Instalar",
      dock: "Adicionar à Dock",
      dismiss: "Fechar, não voltar a propor"
    },
    setting: {
      title: "Instalar a app",
      places: {
        iphone: "A app sattle.me para iPhone, na App Store.",
        ipad: "A app sattle.me para iPad, na App Store.",
        android: "A app sattle.me para Android, no Google Play.",
        computer: "sattle.me neste computador, numa janela própria, como uma app.",
        dock: "sattle.me na Dock deste Mac, numa janela própria, como uma app."
      },
      appStore: "App Store",
      googlePlay: "Google Play"
    },
    dock: {
      title: "Adicionar sattle.me à Dock",
      menu: "Na barra de menus do Safari, selecione <strong>Ficheiro > Adicionar à Dock</strong>.",
      add: "Clique em <strong>Adicionar</strong>: sattle.me abre a partir da Dock, numa janela própria.",
      requirement: "Com o Safari no macOS Sonoma ou posterior.",
      passkey:
        "A app da Dock guarda os seus próprios dados: da primeira vez, volte a iniciar sessão com a sua passkey.",
      done: "Compreendi"
    }
  },
  countryPicker: {
    search: "Pesquisar um país",
    noResult: "Nenhum país encontrado",
    close: "Fechar"
  },
  currencyPicker: {
    title: "Moeda da transferência",
    close: "Fechar"
  },
  card: {
    computerTitle: "Adicione o seu <accent>cartão</accent> a partir do telemóvel",
    computerDescription:
      "Um computador não lê cartões NFC. Digitalize este código com o telemóvel: abre a app, onde inicia sessão com a mesma passkey. Depois aproxime o cartão do telemóvel.",
    computerCode: "Código QR que abre este passo na app do seu telemóvel",
    computerWaiting:
      "À espera do telemóvel: esta página continua assim que o cartão for adicionado.",
    // The same in the app on a device that reads no card (an iPad, useReadsCards.ts).
    deviceDescription:
      "Este dispositivo não lê cartões NFC. Digitalize este código com o telemóvel: abre a app, onde inicia sessão com a mesma passkey. Depois aproxime o cartão do telemóvel.",
    deviceDescriptionNoCode:
      "Este dispositivo não lê cartões NFC. Abra a app no telemóvel e inicie sessão com a mesma passkey; depois aproxime o cartão do telemóvel.",
    deviceWaiting: "À espera do telemóvel: este ecrã continua assim que o cartão for adicionado.",
    addedTitle: "O seu <accent>cartão</accent> foi adicionado",
    addedDescription:
      "Adicionado a partir do telemóvel, também aparece aqui, em « Cartões ». Carregue-o para o usar.",
    webTitle: "Associe o seu <accent>BoltCard</accent> a partir da app",
    webDescription:
      "Um navegador não consegue programar um cartão. Abra a app sattle.me neste telemóvel e inicie sessão com a sua passkey: a associação continuará aí.",
    webDescriptionAndroid:
      "Um navegador não consegue programar um cartão. Abra a app Android sattle.me neste telemóvel, ou instale-a, e inicie sessão com a sua passkey: a associação continuará na app.",
    webDescriptionIphone:
      "Um navegador não consegue programar um cartão. Abra a app iPhone sattle.me neste telemóvel, ou instale-a, e inicie sessão com a sua passkey: a associação continuará na app.",
    retry: "Tentar novamente",
    openSettings: "Abrir as definições",
    activationPending:
      "O seu cartão está programado, mas o seu relay ainda não respondeu. Será ativado da próxima vez que abrir a app com ligação: até lá, não pode pagar.",
    activationNoPush:
      "O seu cartão está pronto, mas este telemóvel não recebe as notificações de pagamento: só paga enquanto a app está no ecrã. As notificações serão ativadas automaticamente se este telemóvel as puder receber.",
    failure: {
      noAccount:
        "A sua sessão está fechada. Inicie sessão novamente com a sua passkey e tente outra vez.",
      nfcUnavailable:
        "O NFC não está disponível ou está desativado neste dispositivo. Ative-o nas definições e tente novamente.",
      notificationsDenied:
        "Permita as notificações do sattle.me nas definições do telemóvel: é por elas que o telemóvel sabe que uma caixa está a ler o seu cartão.",
      relayUnreachable:
        "O relay do cartão não responde. Verifique a ligação e tente novamente. O seu cartão não foi alterado.",
      relayIncompatible:
        "O relay do cartão não usa a versão esperada. O seu cartão não foi alterado.",
      relayTooLong: "O endereço deste relay é demasiado longo para caber num cartão.",
      recordsUnreachable:
        "Respondem demasiado poucos relés da sua conta. Verifique a ligação e tente novamente. O seu cartão não foi alterado.",
      notConfirmed:
        "Os relés da sua conta não confirmaram esta alteração: ainda pode aplicar-se, ou não. Verifique a ligação e tente novamente.",
      notBlank: "Este cartão não está virgem. Peça primeiro ao seu emissor para o repor.",
      ownCard:
        "Este cartão já está em « Cartões ». Para o adicionar de novo, elimine-o primeiro, com o cartão na mão.",
      notThisCard:
        "Este não é o cartão escolhido, ou foi reprogramado noutro lado. Nada foi alterado: aproxime o cartão certo.",
      cardLost:
        "O cartão afastou-se demasiado cedo. Aproxime-o novamente e mantenha-o junto ao telemóvel até ao fim: a associação continuará onde parou.",
      notBoltCard: "Este cartão não é um BoltCard (NTAG 424 DNA).",
      verifyFailed:
        "O cartão foi programado, mas a sua verificação falhou. Aproxime-o novamente para tentar outra vez.",
      versionsExhausted:
        "Este cartão foi programado demasiadas vezes com esta carteira. Use outro cartão.",
      newerApp: "Uma versão mais recente da app guardou este cartão. Atualize a app.",
      walletNotEmpty:
        "A carteira deste cartão não está vazia, ou ainda lhe estão a chegar sats. Levante primeiro o seu saldo para o seu saldo principal: um cartão eliminado deixa de aparecer em qualquer lado, tal como os seus sats. O seu cartão não foi alterado.",
      walletUnavailable:
        "A carteira deste cartão não respondeu: um cartão só é eliminado quando se verifica que a sua carteira está vazia. Verifique a ligação e tente novamente. O seu cartão não foi alterado.",
      cardGone: "Este cartão já não está em « Cartões »: foi eliminado. Nada foi alterado.",
      deletionPending:
        "Os relés da sua conta ainda não registaram a eliminação: o cartão não ficou virgem.",
      migrationDrainFailed:
        "Desta vez não foi possível transferir o saldo deste cartão, e o cartão não foi alterado: tente novamente dentro de momentos.",
      migrationOverDailyLimit:
        "Esta transferência ultrapassa o limite do cartão: 1000 CHF por 24 horas, incluindo as despesas recentes. Nada foi transferido e o cartão não foi alterado: tente novamente quando o saldo estiver abaixo deste limite, ou contacte o suporte.",
      migrationReceiptPending:
        "A transferência foi pedida, mas não foi possível confirmar a tempo a sua chegada à nova carteira. Os seus sats podem já estar a caminho: « Cartões » mostra o cartão e a sua carteira. O cartão não foi alterado: aguarde um momento e tente novamente.",
      migrationMasterKey:
        "Não foi possível recodificar o cartão: a sua chave mestra não é a esperada. O que já foi transferido está na sua nova carteira, que « Cartões » mostra. Tente novamente; se o problema persistir, contacte o suporte.",
      migrationNotWiped:
        "Não foi possível repor o cartão. O que já foi transferido está na sua nova carteira, que « Cartões » mostra. Tente novamente; se o problema persistir, contacte o suporte.",
      migrationCardDisabled:
        "Este cartão está bloqueado no serviço anterior: não pode ser migrado. Se foi você a bloqueá-lo, desbloqueie-o primeiro; caso contrário, contacte o suporte. Nada foi alterado.",
      migrationPaymentPending:
        "Um pagamento deste cartão ainda está em curso no serviço anterior, muitas vezes a transferência acabada de fazer: ainda não pode ser apagado. O cartão não foi alterado: tente novamente dentro de instantes, a migração continuará onde parou.",
      migrationServerUnreachable:
        "A troca com o servidor da Swiss Bitcoin Pay, o único que pode abrir este cartão, não foi concluída. Verifique a sua ligação e mantenha o cartão junto ao telemóvel, depois tente novamente: a associação continuará onde parou.",
      migrationCardUnrecognized:
        "É mesmo um cartão Swiss Bitcoin Pay, mas a sua migração não pôde começar. Nada foi alterado: o cartão e o seu saldo estão intactos. Contacte o suporte em $t(navigation.destinations.settings) › $t(settings.support.group) indicando o código {{code}}.",
      cancelled: "Associação cancelada.",
      failed: "A associação falhou. Tente novamente."
    },
    nfcAlert: "Aproxime o seu BoltCard da parte de cima do telemóvel e mantenha-o no lugar.",
    nfcSuccess: "Cartão associado",
    nfcFailure: "Associação interrompida",
    notificationChannel: "Pagamentos com cartão",
    decline: {
      newPayee:
        "Novo comerciante: o titular deve aprová-lo na sua app sattle.me e voltar a apresentar o cartão.",
      unidentifiedPayee:
        "Comerciante não identificado: o titular deve confirmar o pagamento na sua app sattle.me.",
      unconfirmed: "Pagamento a confirmar pelo titular na sua app sattle.me.",
      notConfirmed: "Pagamento não confirmado no telemóvel do titular.",
      refused: "Pagamento recusado pelo titular do cartão.",
      insufficientBalance: "Saldo do cartão insuficiente.",
      aboveLimit: "Montante acima do limite por pagamento do cartão.",
      dayLimit: "Limite de 24 horas do cartão atingido.",
      hourLimit: "Demasiados pagamentos com este cartão na última hora.",
      suspended: "Cartão em pausa: o titular pode reativá-lo na sua app sattle.me.",
      invalidInvoice: "Fatura não válida para este cartão.",
      expired: "Fatura expirada: crie uma nova.",
      noAmount: "Fatura sem montante: o cartão só paga um montante fixo.",
      outOfBounds: "Montante fora dos limites do cartão (de 1 sat a 1 BTC).",
      alreadyPaid: "O cartão não paga esta fatura: já está liquidada.",
      invalidTap: "Leitura do cartão inválida: apresente o cartão novamente.",
      sendFailed: "O pagamento não saiu, nada foi pago. Apresente o cartão novamente.",
      uncertain:
        "Pagamento interrompido: ainda pode chegar, aguarde alguns segundos antes de tentar novamente.",
      updateApp: "O titular deve atualizar a sua app sattle.me.",
      superseded: "Uma leitura mais recente do cartão substituiu esta.",
      other: "Não foi possível processar o pagamento.",
      cannotReceive: "Este cartão não pode receber de momento. O titular deve abrir a sua app.",
      amountRefused: "Montante recusado."
    },
    payment: {
      title: "Pagamento com cartão",
      close: "Fechar",
      waiting: "Cartão lido, à espera da fatura da caixa…",
      checking: "A verificar o comerciante…",
      delay: {
        minute: "num minuto",
        seconds_one: "em {{count}} segundo",
        seconds_other: "em {{count}} segundos"
      },
      note: {
        newPayee: "Novo comerciante: verifique o montante e o nome antes de pagar.",
        unidentifiedPayee:
          "A caixa não provou quem recebe este pagamento: verifique o montante com o comerciante.",
        unconfirmed: "Verifique o montante e o comerciante."
      },
      pay: "Pagar {{amount}}",
      decline: "Recusar",
      answerIn: "Responda dentro de {{seconds}} s",
      timeOut: "Tempo esgotado",
      timeLabel: "Tempo para responder",
      merchant: "Comerciante",
      noteLabel: "Nota",
      card: "Cartão",
      exactAmount: "Montante exato",
      approve: "Aprovar este comerciante",
      approveCaption: "Os seus próximos pagamentos sairão sem confirmação",
      joined: "{{first}} · {{second}}",
      ofCard: "cartão {{name}}",
      confirming: "Confirme com a sua passkey…",
      paying: "A enviar o pagamento…",
      payingAutomatically: "A enviar o pagamento, sem confirmação…",
      approved: "Este comerciante faz agora parte dos seus comerciantes aprovados.",
      done: "Concluir",
      doneIn: "Concluir ({{seconds}} s)",
      failedTitle: "Pagamento não efetuado",
      nothingPaid: "Nada foi pago.",
      result: {
        completedTitle: "Pagamento efetuado",
        completedBody: "{{amount}} pagos com o seu cartão.",
        completedBodyAutomatic: "{{amount}} pagos com o seu cartão, sem confirmação.",
        pendingTitle: "Pagamento enviado",
        pendingBody:
          "O pagamento de {{amount}} partiu. O seu estado aparece na lista de movimentos.",
        failedTitle: "Pagamento falhado",
        failedBody:
          "O pagamento de {{amount}} não foi concluído. O seu estado aparece na lista de movimentos.",
        declinedTitle: "Pagamento recusado",
        declinedBody: "Recusou este pagamento de {{amount}}. Nada foi pago; a caixa foi informada."
      },
      failure: {
        unreachable: "O relé do cartão não responde, ou este pagamento expirou. Nada foi pago.",
        ended:
          "A caixa já não espera por este pagamento. Nada foi pago: apresente o cartão de novo se necessário.",
        invalidInvoice:
          "A caixa enviou uma fatura que a sua carteira não pode pagar. Nada foi pago.",
        otherNetwork: "A fatura da caixa é de outra rede Bitcoin. Nada foi pago.",
        expired: "A fatura da caixa expirou. Nada foi pago.",
        noAmount: "A fatura da caixa não tem um montante em sats inteiros. Nada foi pago.",
        outOfBounds: "O montante está fora dos limites de um pagamento com cartão. Nada foi pago.",
        suspended: "Este cartão está em pausa. Nada foi pago.",
        alreadyPaid: "Esta fatura já foi paga. Nada foi pago de novo.",
        dayLimit: "Este pagamento ultrapassaria o limite de 24 horas do seu cartão. Nada foi pago.",
        hourLimit: "O seu cartão atingiu o número de pagamentos desta hora. Nada foi pago.",
        aboveLimit: "O montante ultrapassa o limite do seu cartão. Nada foi pago.",
        notYourCard: "Este pagamento não vem de uma leitura do seu cartão. Nada foi pago.",
        replayed: "Esta leitura do seu cartão já foi usada. Nada foi pago.",
        unlock: "O pagamento não foi confirmado. Nada foi pago.",
        insufficientBalance:
          "O saldo do seu cartão não chega para este pagamento e a sua taxa. Nada foi pago: carregue o cartão em « Cartões ».",
        sendFailed:
          "A sua carteira não conseguiu enviar este pagamento, por exemplo por falta de saldo. Nada partiu.",
        uncertain:
          "A sua carteira não confirmou o envio: o pagamento pode ter partido. Verifique a lista de movimentos antes de pagar de outra forma.",
        newerApp:
          "Uma versão mais recente da aplicação registou o seu cartão. Atualize a aplicação. Nada foi pago.",
        otherInvoice:
          "O serviço do comerciante não reconhece esta fatura: pode ter sido substituída pelo caminho. Nada foi pago.",
        settled:
          "O serviço do comerciante indica que esta fatura já está paga. Nada foi pago de novo.",
        newPayee:
          "Sem confirmação {{delay}}: nada foi pago. A caixa foi informada de que este novo comerciante deve ser aprovado na app.",
        newPayeeHomonym: "Sem confirmação {{delay}}: nada foi pago.",
        unidentifiedPayee:
          "Sem confirmação {{delay}}: nada foi pago. A caixa foi informada de que o comerciante não está identificado.",
        unconfirmed: "Sem confirmação {{delay}}: nada foi pago. A caixa foi informada.",
        late: "O pagamento não pôde partir {{delay}}. Nada foi pago.",
        failed: "Este pagamento não pôde ser processado. Nada foi pago."
      }
    },
    payee: {
      quoted: "«{{name}}»",
      unnamed: "Nome desconhecido",
      node: "Nó {{node}}",
      by: {
        address: "identificado pelo seu endereço Lightning",
        node: "identificado pelo seu nó Lightning"
      },
      nodeWarning:
        "Este comerciante é identificado pelo seu nó Lightning, não pelo seu endereço. Se este nó for partilhado (Spark, Wallet of Satoshi, Strike…), aprová-lo aprova também todos os seus outros utilizadores: seriam pagos sem confirmação, dentro dos limites do cartão.",
      formerName: "anteriormente «{{name}}»",
      localName: "nos seus comerciantes: «{{name}}»",
      homonym:
        "Mesmo nome que um comerciante já aprovado, mas conta diferente: verifique antes de pagar.",
      chip: {
        approved: "Aprovado em {{date}}",
        approvedUndated: "Aprovado",
        new: "Novo comerciante",
        unidentified: "Comerciante não identificado",
        unchecked: "Não controlado (modo automático)"
      },
      declaredName: "{{name}}, nome declarado pelo comerciante",
      declaredByNode: "{{name}}, nome declarado pelo nó"
    },
    notice: {
      title: "Pagamento com cartão: {{amount}}",
      body: "{{amount}} para {{name}}",
      askTitle: "Pendente: Pagamento com cartão",
      askBody: "{{amount}} para {{name}}. Clique para confirmar, a caixa está à espera.",
      askBodyUnchecked: "{{amount}}. Clique para confirmar, a caixa está à espera.",
      askBodyNoInvoice: "Clique para confirmar, a caixa está à espera.",
      refusedTitle: "Recusado: Pagamento com cartão ({{amount}} para {{name}})",
      refusedTitleUnchecked: "Recusado: Pagamento com cartão ({{amount}})",
      refusedTitleNoInvoice: "Recusado: Pagamento com cartão",
      pausedBody: "{{card}} está em pausa. Nada foi pago.",
      incomingTitle: "Pagamento a receber",
      incomingBody: "{{amount}} para o seu cartão «{{name}}»",
      incomingFailedTitle: "Não recebido: Pagamento a receber",
      incomingFailedBody:
        "Um terminal tentou enviar-lhe {{amount}}. Abra a app e peça para tentar de novo."
    }
  },
  cards: {
    title: "Cartões",
    locked: {
      title: "Os seus cartões estão bloqueados",
      body: "Desbloqueie a app com a sua passkey para ver e gerir os seus cartões."
    },
    pairOnPhone:
      "Para associar um cartão, abra a aplicação no telemóvel: é ele que o programa, com o cartão encostado.",
    pairOnAndroid:
      "Para associar um cartão, use a app Android sattle.me: é ela que o programa, com o cartão encostado ao telemóvel.",
    pairOnIphone:
      "Para associar um cartão, use a app iPhone sattle.me: é ela que o programa, com o cartão encostado ao telemóvel.",
    shop: {
      order: "Encomendar cartões",
      title: "Escolha o seu cartão",
      lead: "Vários designs, para encomendar na loja sattle.me."
    },
    loading: "A carregar os seus cartões…",
    failed: {
      noAccount:
        "A sua sessão está fechada. Desbloqueie a aplicação com a sua passkey e tente novamente.",
      unreachable:
        "Não foi possível ler os seus cartões: os relés da sua conta não respondem. Verifique a ligação e tente novamente."
    },
    retry: "Tentar novamente",
    map: {
      title: "Onde pagar com o seu cartão",
      source: "Lightning sem contacto · BTC Map",
      desktopSubtitle: "As lojas que aceitam pagamentos Lightning sem contacto · mapa do BTC Map",
      openSite: "Abrir btcmap.org",
      loading: "A carregar o mapa…",
      failedTitle: "O mapa não foi carregado",
      failedBody:
        "O BTC Map não responde, ou o dispositivo está offline. Verifique a ligação e tente novamente.",
      openInBrowser: "Abrir btcmap.org no navegador",
      frameTitle: "Mapa do BTC Map das lojas que aceitam pagamentos sem contacto"
    },
    unnamed: "Cartão {{id}}",
    carousel: "Os seus cartões",
    slot: "Cartão {{n}} de {{count}}: {{label}}",
    add: "Adicionar um cartão",
    cardOf: "Cartão {{name}}",
    order: {
      organize: "Organizar",
      organizeA11y: "Organizar os cartões",
      title: "Ordem dos cartões",
      lead: "Mantenha premida uma pega e arraste. O primeiro cartão aparece ao abrir «Cartões», em todos os seus dispositivos.",
      rowLead: "Arraste um cartão para o seu lugar (ou ← →). O primeiro aparece ao abrir.",
      save: "Guardar",
      cancel: "Cancelar",
      close: "Fechar",
      saved: "Ordem dos cartões guardada",
      failedTitle: "Ordem não guardada",
      unsaved: "Os relés da sua conta não responderam: verifique a ligação e tente novamente",
      newer: "Foi escolhida numa versão mais recente da aplicação: atualize-a para a alterar",
      moveUp: "Subir",
      moveDown: "Descer",
      moveLeft: "Mover para a esquerda",
      moveRight: "Mover para a direita",
      row: "{{label}}, {{n}} de {{count}}",
      moved: "{{label}}, agora {{n}} de {{count}}",
      previous: "Cartões anteriores",
      next: "Cartões seguintes"
    },
    // "Add a card", in "Cards" and the sign-up (AddCardFlow.tsx).
    adding: {
      guide: {
        title: "Antes de começar",
        subtitle: "Um BoltCard virgem. Um cartão da antiga app é migrado, com o seu saldo.",
        card: "Um BoltCard virgem",
        cardBody: "Um cartão da antiga app é migrado, com o seu saldo.",
        notifications: "As notificações",
        notificationsBody:
          "Permita-as quando o telemóvel pedir: é através delas que sabe que uma caixa lê o cartão.",
        start: "Começar"
      },
      web: {
        note: "Um computador não lê cartões NFC: um cartão adiciona-se na app, no telemóvel, com o cartão na mão.",
        noteDevice:
          "Este dispositivo não lê cartões NFC: um cartão adiciona-se na app, no telemóvel, com o cartão na mão.",
        noteAndroid:
          "Um navegador não consegue programar um cartão: um cartão adiciona-se na app Android sattle.me, com o cartão na mão.",
        noteIphone:
          "Um navegador não consegue programar um cartão: um cartão adiciona-se na app iPhone sattle.me, com o cartão na mão.",
        where: "Contra o telemóvel",
        whereBody: "Mantenha o cartão no lugar até ao fim, alguns segundos.",
        code: "Código QR que abre « Adicionar um cartão » na app do telemóvel",
        scan: "Digitalize este código com o telemóvel: abre « Adicionar um cartão » na app.",
        noApp: "Ainda não tem a app?"
      },
      steps: {
        label: "Passos para adicionar o cartão",
        notifications: "Notificações permitidas",
        notificationsTodo: "Autorização das notificações",
        notificationsRunning: "A autorizar as notificações",
        notificationsFailed: "Notificações não permitidas",
        notificationsCaption: "É assim que o seu telemóvel sabe que uma caixa lê o cartão",
        relay: "Relé do cartão acessível",
        relayTodo: "Verificação do relé do cartão",
        relayRunning: "A verificar o relé do cartão",
        relayFailed: "Relé do cartão não verificado",
        card: "Cartão aproximado",
        cardTodo: "Aproximação do cartão",
        cardRunning: "À espera do cartão",
        cardFailed: "Cartão não reconhecido",
        cardIos: "Por cima do telemóvel, até à confirmação",
        cardAndroid: "Contra a parte de trás do telemóvel, até à vibração",
        programming: "Cartão programado",
        programmingTodo: "Programação do cartão",
        programmingRunning: "A programar o cartão",
        programmingFailed: "Cartão não programado",
        programmingCaption: "Não mexa o cartão",
        activating: "Cartão ativado",
        activatingTodo: "Ativação do cartão",
        activatingRunning: "A ativar o cartão",
        activatingFailed: "Cartão não ativado",
        activatingPending: "Ativação por concluir",
        activatingCaption: "O relé regista este telemóvel",
        prepTitle: "A preparar…",
        prepSubtitle: "Duas verificações antes do cartão",
        holdIos: "Segure o cartão por cima do telemóvel",
        holdAndroid: "Segure o cartão contra a parte de trás do telemóvel",
        holdSubtitle: "Um BoltCard virgem",
        keepTitle: "Mantenha o cartão no lugar",
        keepSubtitle: "Programação para a sua carteira",
        almostTitle: "Quase pronto",
        almostSubtitle: "Pode afastar o cartão",
        doneTitle: "Cartão adicionado",
        doneSubtitle: "Carregue-o para o usar",
        failedTitle: "Não foi possível adicionar o cartão",
        failedNothing: "Nada foi escrito no cartão",
        failedGoesOn: "Retomará onde parou",
        notificationsDenied: "Notificações recusadas",
        notificationsDeniedCaption: "Permita-as nas definições do telemóvel e tente novamente.",
        nfcUnavailable: "NFC indisponível",
        lost: "Cartão afastado demasiado cedo",
        lostIos:
          "Aproxime-o de novo e mantenha-o no lugar até à confirmação: a adição retomará onde parou.",
        lostAndroid:
          "Aproxime-o de novo e mantenha-o no lugar até à vibração: a adição retomará onde parou.",
        relayUnreachable: "Relé inacessível",
        relayUnreachableCaption:
          "{{host}} não responde: verifique a ligação deste telemóvel e tente novamente",
        relayIncompatible: "Relé incompatível",
        relayIncompatibleCaption:
          "{{host}} não fala a versão esperada: atualize a app e tente novamente",
        recordsUnreachable: "Relés da conta inacessíveis",
        recordsUnreachableCaption:
          "Respondem poucos relés da sua conta: verifique a ligação deste telemóvel e tente novamente",
        notBlank: "Cartão não virgem",
        migrationCardUnrecognized: "Migração impossível por agora",
        notBoltCard: "Cartão não compatível",
        notBoltCardCaption:
          "Este cartão não é um BoltCard (NTAG 424 DNA): aproxime um BoltCard virgem",
        ownCard: "Cartão já adicionado",
        verifyFailed: "Verificação falhada",
        cancelled: "Leitura do cartão cancelada",
        failed: "Não foi possível adicionar o cartão: tente novamente",
        recharge: "Carregar o cartão",
        later: "Mais tarde",
        cancel: "Cancelar",
        stateTodo: ": por fazer",
        stateRunning: ": em curso",
        stateDone: ": feito",
        stateFailed: ": falhou",
        stateWarning: ": a verificar"
      },
      migration: {
        heading: "Migração do cartão",
        foundTitle: "Cartão Swiss Bitcoin Pay detetado",
        toTransfer: "Saldo a transferir",
        reading: "A ler o saldo…",
        amountA11y: "{{amount}} sats",
        whatLabel: "O que vai acontecer",
        whatTransfer: "O seu saldo é transferido para a carteira do cartão, na sua app.",
        whatErase:
          "Aproxima o cartão uma segunda vez: é apagado e depois programado para a sua carteira.",
        whatVisual: "Mantém a sua imagem e o seu número.",
        confirm: "Transferir e migrar",
        label: "Passos da migração",
        transferred: "Saldo transferido",
        transferTodo: "Transferência do saldo",
        transferRunning: "A transferir o saldo",
        recognized: "Cartão reconhecido",
        recognizedTodo: "Reconhecimento do cartão",
        recognizedRunning: "A reconhecer o cartão",
        recognizedFailed: "Cartão não reconhecido",
        recognizedCaption: "A sua carteira guarda o que já transferiu",
        nothingCaption: "Nenhum saldo a transferir",
        receivedCaption: "{{amount}} recebidos",
        sendingCaption: "{{amount}} a caminho",
        heldSecond: "Cartão aproximado uma segunda vez",
        heldSecondTodo: "Aproximação do cartão uma segunda vez",
        heldAgain: "Cartão aproximado mais uma vez",
        heldAgainTodo: "Aproximação do cartão mais uma vez",
        programmed: "Cartão apagado e programado",
        programmedTodo: "Apagamento e programação do cartão",
        programmedRunning: "A apagar e programar o cartão",
        activated: "Cartão ativado",
        doneTitle: "Cartão migrado",
        doneSubtitle: "Paga agora a partir da sua própria carteira, dentro dos seus limites.",
        doneSubtitleVisual:
          "Mantém a sua imagem e o seu número, e paga agora a partir da sua própria carteira, dentro dos seus limites.",
        failedTitle: "A migração não foi concluída",
        failedGoesOn: "Retomará onde parou",
        failed: "A migração falhou: tente novamente",
        notTransferred: "Saldo não transferido",
        transferUnconfirmed: "Transferência não confirmada",
        lostIos:
          "Aproxime-o de novo e mantenha-o no lugar até à confirmação: a migração retomará onde parou.",
        lostAndroid:
          "Aproxime-o de novo e mantenha-o no lugar até à vibração: a migração retomará onde parou.",
        transferTitle: "Transferência do saldo",
        transferSubtitle: "{{amount}} vão para a carteira do cartão. Mantenha o cartão à mão.",
        keepTitle: "Mantenha o cartão no lugar",
        keepSubtitle: "Apagamento e programação: não o mexa.",
        almostTitle: "Quase pronto",
        almostSubtitle: "Pode afastar o cartão.",
        holdSecond: "Aproxime o cartão uma segunda vez",
        holdAgain: "Aproxime o cartão mais uma vez",
        holdSubtitleIos:
          "Por cima do telemóvel, até à confirmação: vai ser apagado e depois programado.",
        holdSubtitleAndroid:
          "Contra a parte de trás do telemóvel, até à vibração: vai ser apagado e depois programado.",
        finish: "Concluir"
      }
    },
    // "Cards", the screen.
    home: {
      firstCard: "Adicione o seu primeiro cartão",
      newCard: "Novo cartão",
      addLead:
        "Um BoltCard virgem paga a partir da sua própria carteira de autocustódia, que carrega aqui.",
      steps: {
        program: {
          title: "Programe-o",
          caption: "Encoste o cartão virgem ao telemóvel: é ele que o programa."
        },
        recharge: {
          title: "Carregue-o",
          caption: "Tem a sua própria carteira: envie-lhe os sats que poderá gastar."
        },
        pay: {
          title: "Pague com um gesto",
          caption:
            "Aproxime-o do terminal de um comerciante: ele paga, dentro dos limites que escolher."
        }
      },
      reading: "A ler o saldo…",
      received: "{{amount}} recebidos",
      detected: "{{amount}} detetados num endereço Bitcoin",
      detectedBody: "{{card}} · ainda não adicionados ao saldo",
      balanceA11y: "Saldo do cartão: {{amount}} sats",
      withdraw: "Levantar",
      withdrawA11y: "Levantar do cartão",
      history: "Histórico",
      rechargeA11y: "Carregar o cartão",
      historyCaption: "Todos os movimentos do cartão",
      withdrawEmpty: "Nada para levantar",
      sendCaption: "Para outra carteira",
      sendCaptionMain: "Para outra carteira ou o meu saldo principal",
      migratingNote:
        "A migração deste cartão não está concluída: ainda não paga. O que já transferiu está na sua carteira, abaixo.",
      finishMigration: "Concluir a migração",
      finishOnPhone: "Termine-a na aplicação do telemóvel, com o cartão encostado.",
      security: "Segurança",
      pause: "Pausar",
      pauseCaption: "Recusa qualquer pagamento, sem esquecer nada. O interruptor volta a ativá-lo.",
      limits: "Limites",
      payees: "Pagamentos sem confirmação",
      payeesReading: "A ler…",
      payeesPending: "ainda não nos relés",
      payeesUnread: "Ainda não lido",
      payeesNewer: "Atualize a app",
      card: "Cartão",
      customize: "Personalizar",
      customizeCaption: "Nome e aspeto",
      customizeIssuer: "Nome · imagem do emissor",
      relay: "Relé e programação",
      advanced: "Definições avançadas",
      advancedRelayReady: "Relé pronto",
      delete: "Eliminar o cartão",
      deleteCaption: "O cartão e todos os seus dados desaparecem da aplicação",
      deleteUnread: "Primeiro é preciso ler o seu saldo"
    },
    // "Limits".
    limits: {
      edit: "Alterar",
      back: "Voltar aos limites",
      reading: "A ler os pagamentos…",
      unread: "Os relés da sua conta não responderam: o que o cartão já pagou não é mostrado.",
      unreadPhone:
        "Não foi possível ler os pagamentos deste telemóvel: o que o cartão já pagou não é mostrado.",
      notePhone:
        "Segundo os pagamentos feitos por este telemóvel. As janelas deslizam: cada pagamento liberta-se 24 h (ou 1 h) depois.",
      noteWeb:
        "Segundo os pagamentos do cartão que os relés da sua conta guardam. As janelas deslizam: cada pagamento liberta-se 24 h (ou 1 h) depois.",
      at: "às {{time}}",
      tomorrowAt: "amanhã às {{time}}",
      on: "a {{date}}",
      confirm: "Confirmar com a minha passkey",
      fiatHint: "Ou seja {{fiat}} à taxa atual · {{max}} sats no máximo",
      satsHint: "{{max}} sats no máximo",
      countHint: "{{max}} no máximo",
      preview: {
        reached: "Limite atingido",
        hourLeft_one: "Ainda {{count}} pagamento",
        hourLeft_other: "Ainda {{count}} pagamentos",
        hourNext: "Próximo pagamento possível {{when}}"
      },
      day: {
        title: "Em 24 horas",
        of: "de {{max}} sats",
        limit: "Limite: {{max}} sats",
        left: "Ainda {{amount}} sats, ou seja {{fiat}}",
        leftSats: "Ainda {{amount}} sats",
        reached: "Limite atingido: o cartão recusa qualquer pagamento",
        release: "{{amount}} sats libertam-se {{when}}",
        lead: "Um pagamento que, com os das últimas 24 horas, ultrapassasse este limite é recusado.",
        used: "Já usado: {{amount}} sats.",
        field: "Limite em 24 horas",
        belowUsed:
          "Já usou {{amount}} sats: o cartão recusará qualquer pagamento até a janela se libertar.",
        belowPayment:
          "Inferior ao limite por pagamento ({{amount}} sats): é este limite de 24 h que limitará cada pagamento."
      },
      hour: {
        title: "Esta hora",
        of_one: "pagamento de {{max}}",
        of_other: "pagamentos de {{max}}",
        limit_one: "Limite: {{count}} pagamento por hora",
        limit_other: "Limite: {{count}} pagamentos por hora",
        release: "O pagamento das {{paid}} liberta-se {{when}}",
        reached: "Limite atingido: próximo pagamento possível {{when}}",
        formTitle: "Pagamentos por hora",
        lead: "Um pagamento que, com os da última hora, ultrapassasse este número é recusado.",
        used_one: "Já nesta hora: {{count}} pagamento.",
        used_other: "Já nesta hora: {{count}} pagamentos.",
        field: "Pagamentos por hora",
        belowUsed_one:
          "Já fez {{count}} pagamento nesta hora: o cartão recusará qualquer pagamento até a janela se libertar.",
        belowUsed_other:
          "Já fez {{count}} pagamentos nesta hora: o cartão recusará qualquer pagamento até a janela se libertar."
      },
      payment: {
        title: "Por pagamento",
        caption: "Um pagamento mais alto é recusado",
        lead: "Um pagamento superior a este limite é recusado.",
        field: "Limite por pagamento",
        aboveDay:
          "Superior ao limite em 24 horas ({{amount}} sats): é o limite de 24 h que limitará cada pagamento."
      }
    },
    // "Customize": a card's "Name" and "Look".
    customize: {
      title: "Personalizar o cartão",
      name: "Nome",
      clear: "Apagar o nome",
      taken:
        "Outro dos seus cartões já se chama {{name}}. Um nome diferente distingue-os no momento de pagar.",
      look: "Aspeto",
      lookKind: "Tipo de aspeto",
      color: "Cor",
      image: "Imagem",
      // Read by screen readers only.
      colors: {
        ink: "Tinta",
        night: "Noite",
        plum: "Ameixa",
        bordeaux: "Bordéus",
        fir: "Abeto",
        lagoon: "Lagoa",
        copper: "Cobre",
        bitcoin: "Bitcoin"
      },
      choosePhoto: "Escolher uma foto",
      chooseImage: "Escolher uma imagem",
      takePhoto: "Tirar uma foto",
      imageNote: "Depois irá enquadrá-la no formato do cartão. Substituirá a cor.",
      errors: {
        photoDenied:
          "Permita o acesso às suas fotos nas definições do dispositivo e tente novamente.",
        cameraDenied:
          "A câmara não abre. Permita-a nas definições do dispositivo e tente novamente.",
        unreadable: "Esta imagem não pode ser usada. Escolha outra.",
        imageUnpublished:
          "Não foi possível guardar a imagem nos relés da sua conta. Verifique a ligação e tente novamente.",
        failed: "Não foi possível alterar o cartão. Tente novamente."
      }
    },
    // "Frame the image".
    frame: {
      title: "Enquadrar a imagem",
      hint: "Arraste para mover, aperte ou use os botões para fazer zoom.",
      hintWeb: "Arraste a imagem para a mover; a roda ou os botões fazem zoom.",
      area: "Imagem a enquadrar",
      zoomValue: "Zoom {{zoom}}",
      zoomIn: "Aproximar",
      zoomOut: "Afastar",
      moveLeft: "Mover a imagem para a esquerda",
      moveRight: "Mover a imagem para a direita",
      moveUp: "Mover a imagem para cima",
      moveDown: "Mover a imagem para baixo",
      use: "Usar esta imagem"
    },
    status: {
      active: "Ativo",
      suspended: "Em pausa",
      migrating: "Migração por concluir"
    },
    sync: {
      ready: "Pronto",
      noPush: "Sem notificações",
      unreachable: "Relé inacessível",
      refused: "Erro do relé"
    },
    onPhone: {
      label: "No seu telemóvel",
      openApp: "Abra a sattle.me no seu telemóvel",
      openAppScan: "Ou digitalize este código com ele: abre « Cartões » na app.",
      hold: "Aproxime o cartão do telemóvel",
      code: "Código QR que abre « Cartões » na app no seu telemóvel"
    },
    relay: {
      checking: "A verificar o cartão…",
      readyTitle: "O cartão está pronto",
      readyBody:
        "O seu relé, {{host}}, acorda este telemóvel a cada pagamento. Não detém chaves nem fundos.",
      stateTitle: "Estado do cartão",
      reachable: "Relé acessível",
      defaultCaption: "{{host}}, relé predefinido",
      programmed: "Cartão programado para este relé",
      programmedCaption: "Os seus próximos toques são aí esperados",
      notWoken: "Este telemóvel não é acordado",
      notWokenCaption:
        "Notificações desativadas: o cartão só paga quando a app está aberta neste telemóvel.",
      noTokenCaption:
        "Este telemóvel não recebe as notificações de pagamento: o cartão só paga quando a app está aberta neste telemóvel.",
      enableNotifications: "Ativar as notificações",
      unreachable: "Relé inacessível",
      unreachableCaption:
        "{{host}} não respondeu a este telemóvel: o cartão não pode pagar enquanto não responder.",
      refused: "Erro do relé",
      refusedCaption: "{{host}} recusou o canal do cartão: não pode pagar enquanto o recusar.",
      uncheckedTitle: "Estado não verificado",
      uncheckedCaption:
        "Não foi possível ler o estado do cartão neste telemóvel. Tente novamente dentro de instantes.",
      change: "Mudar de relé",
      changeCaption: "Para um relé que aloja você mesmo",
      sourceLink: "sattleme/relay no github.com",
      webCaption: "Acorda o seu telemóvel a cada pagamento do cartão, sem deter chaves nem fundos.",
      webNote: "Um computador não lê cartões NFC: o cartão programa-se na app, num telemóvel.",
      webNoteAndroid:
        "Um navegador não consegue programar um cartão: programa-se na app Android sattle.me.",
      webNoteIphone:
        "Um navegador não consegue programar um cartão: programa-se na app iPhone sattle.me.",
      deviceNote:
        "Este dispositivo não lê cartões NFC: o cartão programa-se na app, num telemóvel.",
      webOnPhone: "No telemóvel",
      webStepsTitle: "No seu telemóvel, com o cartão na mão",
      webHoldCaption: "Quando a app o pedir, até ao fim dos passos.",
      defaultLink: "Relé predefinido",
      fieldInvalid: "Introduza um endereço completo",
      fieldLong: "Introduza um endereço com {{max}} caracteres no máximo",
      fieldUnreachable: "Relé inacessível: verifique o endereço",
      fieldIncompatible: "Relé incompatível com este cartão",
      moved: "O cartão passa agora por {{host}}",
      steps: {
        label: "Passos da mudança de relé",
        relay: "Novo relé acessível",
        relayTodo: "Verificação do novo relé",
        relayRunning: "A verificar o novo relé",
        relayFailed: "Novo relé não verificado",
        relayCaption: "{{host}}, versão esperada",
        card: "Cartão aproximado",
        cardTodo: "Aproximação do cartão",
        cardRunning: "À espera do cartão",
        cardFailed: "Cartão não reconhecido",
        cardAndroid: "Contra a parte de trás do telemóvel, até à vibração",
        cardIos: "Por cima do telemóvel, até à confirmação",
        programming: "Programado para este relé",
        programmingTodo: "Programação para este relé",
        programmingRunning: "A ser programado para este relé",
        programmingFailed: "Não programado para este relé",
        programmingCaption: "Não mexa o cartão",
        former: "Relé anterior esquecido",
        formerTodo: "Relé anterior a esquecer",
        formerRunning: "A esquecer o relé anterior",
        formerFailed: "Relé anterior não esquecido",
        formerCaption: "{{relay}} já não recebe os seus toques",
        formerDown: "Relé anterior inacessível",
        formerDownCaption: "{{relay}} não respondeu: o seu canal fica lá, sem efeito",
        formerRefused: "Relé anterior com erro",
        formerRefusedCaption: "{{relay}} recusou esquecer o seu canal: fica lá, sem efeito",
        formerUnknown: "Relé anterior a verificar",
        formerUnknownCaption:
          "{{relay}} respondeu sem o confirmar: o seu canal talvez tenha ficado lá, sem efeito",
        lost: "Cartão afastado demasiado cedo",
        lostAndroid:
          "Aproxime-o de novo e mantenha-o no lugar até à vibração: a mudança retomará onde parou.",
        lostIos:
          "Aproxime-o de novo e mantenha-o no lugar até à confirmação: a mudança retomará onde parou.",
        holdAndroid: "Segure {{name}} contra a parte de trás do telemóvel",
        holdIos: "Segure {{name}} por cima do telemóvel",
        holdSubtitle: "Vai passar por {{host}}",
        keepTitle: "Mantenha o cartão no lugar",
        keepSubtitle: "Programação para o novo relé",
        almostTitle: "Quase pronto",
        almostSubtitle: "Pode afastar o cartão",
        doneTitle: "O cartão passa por {{host}}",
        doneSubtitle: "Mantém o nome, o saldo e as definições",
        failedTitle: "A mudança não foi concluída",
        failedNothing: "Nada foi escrito neste cartão",
        failedGoesOn: "Retomará onde parou",
        checkingTitle: "A verificar o novo relé",
        relayUnreachable:
          "{{host}} não responde: verifique a ligação deste telemóvel e tente novamente",
        relayIncompatible: "{{host}} não fala a versão esperada",
        recordsUnreachable:
          "Respondem poucos relés da sua conta: verifique a ligação deste telemóvel e tente novamente",
        cancelled: "Leitura do cartão cancelada",
        failed: "A mudança falhou: tente novamente",
        resetNotice:
          "Enquanto a mudança não for concluída, o cartão deixa de pagar e de aparecer em « Cartões ». Com « Adicionar um cartão », volta no relé predefinido, com o seu saldo, o seu nome e os seus limites.",
        finish: "Concluir",
        cancel: "Cancelar",
        stateTodo: ": por fazer",
        stateRunning: ": em curso",
        stateDone: ": feito",
        stateFailed: ": falhou",
        stateWarning: ": a verificar"
      }
    },
    history: {
      title: "Histórico",
      subtitle: "Cartão {{name}}",
      reading: "A ler o histórico…",
      failed: "Os relés da sua conta não responderam: o histórico não pode ser mostrado.",
      legacyUnread:
        "Nem todos os relés da sua conta responderam: podem faltar movimentos antigos do cartão.",
      ownOnly:
        "Os relés da sua conta não responderam: podem faltar os pagamentos feitos pelos seus outros telemóveis.",
      walletFailed:
        "Não foi possível ler a carteira do cartão: os seus últimos carregamentos e levantamentos podem faltar.",
      newer: "Alguns movimentos só aparecem com uma versão mais recente da app.",
      empty: "Nenhum movimento para este cartão.",
      pendingGroup: "Em curso",
      deposit: "Depósito Bitcoin",
      depositConfirming: "Recebido · à espera de confirmação",
      depositClaiming: "Confirmado · a ser adicionado ao saldo",
      depositFees: "À espera de taxas mais baixas: {{asked}} pedidos, {{max}} no máximo",
      depositFeesUnknown: "À espera de taxas mais baixas: {{max}} sats no máximo",
      at: "{{time}} · {{what}}",
      paid: "Pago",
      refused: "Recusado: {{reason}}",
      refusedPlain: "Recusado",
      failedRow: "Falhou: nada saiu",
      uncertain: "Incerto: talvez tenha saído",
      sending: "A enviar",
      noName: "Pagamento com cartão",
      recharge: "Carregamento",
      recovered: "Fundos recuperados",
      return: "Levantamento",
      toMain: "Para o meu saldo principal",
      ways: {
        main: "Do meu saldo principal",
        invoice: "Fatura Lightning",
        address: "Endereço Lightning",
        onchain: "Endereço Bitcoin",
        onchainFee: "Endereço Bitcoin, taxa {{fee}}",
        lnurl: "Link LNURL",
        spark: "Endereço Spark",
        terminal: "A partir de um terminal"
      },
      means: {
        main: "O meu saldo principal",
        invoice: "Fatura Lightning",
        address: "Endereço Lightning",
        onchain: "Endereço Bitcoin",
        lnurl: "Link LNURL",
        spark: "Endereço Spark",
        terminal: "Terminal"
      },
      showMonth: "Mostrar {{month}}",
      showMonthAll: "Mostrar {{month}} completo",
      monthFailed: "Não foi possível ler este mês: os relays da sua conta não responderam.",
      monthIncomplete: "Não foi possível ler uma parte dos meses mostrados.",
      legacy: {
        pinNeeded:
          "O histórico deste cartão na Swiss Bitcoin Pay está protegido pelo PIN que lhe deu. Introduza-o para o adicionar aqui.",
        open: "Recuperar o histórico",
        failed: "Não foi possível recuperar o histórico deste cartão na Swiss Bitcoin Pay.",
        title: "Histórico da Swiss Bitcoin Pay",
        lead: "Introduza o PIN que deu a este cartão na Swiss Bitcoin Pay: o seu histórico junta-se ao do cartão.",
        pin: "PIN",
        submit: "Recuperar",
        note: "Serve uma única vez, para ler o histórico do cartão na Swiss Bitcoin Pay: a sattle.me não o guarda.",
        errors: {
          pinInvalid: "PIN incorreto",
          pinLocked:
            "Demasiadas tentativas: a Swiss Bitcoin Pay recusa este PIN durante algum tempo. Tente novamente mais tarde.",
          failed:
            "Não foi possível recuperar o histórico. Verifique a sua ligação e tente novamente."
        }
      },
      reasons: {
        declined: "não confirmado no telemóvel",
        newPayee: "novo comerciante não confirmado",
        unidentifiedPayee: "comerciante não identificado, não confirmado",
        unconfirmed: "não confirmado a tempo",
        insufficientBalance: "saldo do cartão insuficiente",
        invalidInvoice: "fatura inválida",
        expired: "fatura expirada",
        noAmount: "fatura sem montante",
        alreadyPaid: "fatura já paga",
        outOfBounds: "montante fora dos limites",
        aboveLimit: "acima do limite por pagamento",
        dayLimit: "limite de 24 horas atingido",
        hourLimit: "demasiados pagamentos nesta hora",
        suspended: "cartão em pausa",
        invalidTap: "leitura do cartão inválida",
        failed: "pagamento falhado",
        superseded: "substituído por outra leitura",
        unavailable: "pagamento não processado"
      },
      motives: {
        declined: "Não confirmado no telemóvel",
        newPayee: "Novo comerciante, não confirmado a tempo",
        unidentifiedPayee: "Comerciante não identificado, não confirmado a tempo",
        unconfirmed: "Não confirmado a tempo",
        insufficientBalance: "Saldo do cartão insuficiente",
        invalidInvoice: "Fatura inválida",
        expired: "Fatura expirada",
        noAmount: "Fatura sem montante",
        alreadyPaid: "Fatura já paga",
        outOfBounds: "Montante fora dos limites",
        aboveLimit: "Acima do limite por pagamento",
        dayLimit: "Limite de 24 horas atingido",
        hourLimit: "Demasiados pagamentos nesta hora",
        suspended: "Cartão em pausa",
        invalidTap: "Leitura do cartão inválida",
        failed: "A carteira do cartão não o enviou",
        superseded: "Substituído por outra leitura do cartão",
        unavailable: "Não foi possível processar o pagamento"
      },
      detail: {
        payment: "Pagamento",
        refused: "Pagamento recusado",
        failed: "Pagamento falhado",
        paid: "Pago",
        paidWith: "Pago · {{payee}}",
        merchant: "Comerciante",
        payee: {
          approved: "comerciante aprovado",
          new: "novo comerciante",
          unidentified: "comerciante não identificado",
          unchecked: "não controlado (modo automático)"
        },
        refusedPill: "Recusado · nada saiu",
        failedPill: "Falhou · nada saiu",
        uncertainPill: "Incerto · talvez tenha saído",
        sendingPill: "A enviar",
        refusedMotive: "Recusado",
        failedMotive: "A carteira do cartão não o enviou",
        date: "Data",
        value: "Valor",
        valueThen: "No momento da transação: {{fiat}}",
        valueNow: "Agora: {{fiat}}",
        valueNowReading: "Agora: a ler a cotação",
        valueNowUnknown: "Agora: cotação indisponível",
        note: "Nota",
        motive: "Motivo",
        fees: "Taxa",
        noFee: "Nenhuma",
        feeDeducted: "{{fee}}, deduzidos",
        way: "Tipo de pagamento",
        to: "Para",
        mainBalance: "O meu saldo principal",
        received: "Recebido",
        description: "Descrição",
        transaction: "Transação",
        copyTx: "Copiar o identificador da transação",
        txCopied: "Identificador da transação copiado",
        openTx: "Ver a transação em {{explorer}}",
        approve: "Aprovar este comerciante",
        approveNote:
          "Ser-lhe-á pedida a sua passkey. Os seus próximos pagamentos passarão sem confirmação, dentro dos limites do cartão.",
        approved: "Comerciante aprovado para este cartão",
        approvedNote:
          "Comerciante aprovado: os seus próximos pagamentos passarão sem confirmação, dentro dos limites do cartão.",
        approveFailed: "Não foi possível aprovar o comerciante. Tente novamente.",
        homonym:
          "Mesmo nome que um comerciante já aprovado, mas conta diferente: só pode ser aprovado ao confirmar um pagamento nele, depois de verificar no local."
      }
    },
    sheet: {
      close: "Fechar",
      nameInvalid: "Uma linha de {{max}} caracteres no máximo.",
      save: "Guardar",
      ceilingInvalid: "Um número inteiro de sats, de 1 a {{max}}.",
      hourInvalid: "Um número inteiro, de 1 a {{max}}.",
      relayHint:
        "O relé acorda o seu telemóvel quando uma caixa lê o cartão; não detém chaves nem fundos. O cartão será reprogramado: mantenha-o à mão.",
      relayField: "Endereço do relé",
      relayPlaceholder: "rele.example.com",
      program: "Programar o cartão",
      back: "Voltar",
      done: "Concluir",
      failedTitle: "A operação não foi concluída",
      changeFailed: "Não foi possível guardar a alteração. Tente novamente.",
      nfcSuccess: "Cartão pronto",
      nfcFailure: "Operação interrompida"
    },
    delete: {
      topUpTitle: "Há um carregamento em curso",
      topUpBody:
        "A Mt Pelerin entrega os seus sats no endereço Lightning deste cartão. Depois de eliminado, o cartão não os receberá: aguarde o fim do carregamento ou escreva à Mt Pelerin.",
      card: {
        drainBody:
          "Ainda contém <strong>{{amount}}</strong>. Esvazie-o para um endereço lightning, bitcoin ou Spark antes de o eliminar.",
        drainBodyArriving:
          "Ainda contém <strong>{{amount}}</strong>, e <strong>{{arriving}}</strong> estão a chegar a um endereço Bitcoin. Esvazie-o, e novamente quando estes <strong>{{arriving}}</strong> forem creditados.",
        drainBodyArrivingOnly:
          "<strong>{{arriving}}</strong> estão a chegar a um endereço Bitcoin deste cartão. Esvazie-o quando estes sats forem creditados, antes de o eliminar."
      },
      drainTitle: "Esvazie primeiro <accent>{{name}}</accent>",
      drainBody:
        "Ainda contém <strong>{{amount}}</strong>. Levante-os para o seu saldo principal antes de o eliminar.",
      drainBodyArriving:
        "Ainda contém <strong>{{amount}}</strong>, e <strong>{{arriving}}</strong> estão a chegar a um endereço Bitcoin. Levante o seu saldo para o seu saldo principal e depois estes <strong>{{arriving}}</strong>, uma vez adicionados.",
      drainBodyArrivingOnly:
        "<strong>{{arriving}}</strong> estão a chegar a um endereço Bitcoin deste cartão. Levante-os para o seu saldo principal, uma vez adicionados, antes de o eliminar.",
      drainConfirm: "Levantar",
      title: "Eliminar {{name}}",
      gone: "Apagado para sempre",
      goneSettings: "O seu nome e as suas definições, comerciantes aprovados incluídos",
      goneHistory: "O seu histórico",
      goneAddress: "O seu endereço Lightning",
      inHand: "Tenho o cartão comigo",
      inHandCaption: "Encostado ao telemóvel, volta a ficar virgem",
      confirm: "Eliminar o cartão",
      withoutTitle: "Eliminar {{name}} sem o cartão?",
      withoutBody:
        "Os seus dados são apagados e nunca mais poderá pagar. Se o encontrar, « Adicionar um cartão » torná-lo-á virgem.",
      withoutConfirm: "Eliminar",
      cardLabel: "O cartão",
      withCard: "Tenho-o comigo",
      withCardCaption: "Volta a ficar virgem",
      withoutCard: "Não o tenho",
      withoutCardCaption: "Nunca mais pagará",
      withoutNote:
        "Se o encontrar, « Adicionar um cartão », na app do seu telemóvel, torná-lo-á virgem.",
      webUnder: "« {{inHand}} » fica marcado.",
      webHoldCaption: "Quando a app o pedir.",
      understood: "Percebi",
      deleting: "A eliminar…",
      failedTitle: "A eliminação não foi concluída",
      failedBody: "Tente novamente; se o problema persistir, contacte o suporte.",
      done: "{{name}} foi eliminado",
      pendingCaption:
        "Os relés da sua conta ainda não registaram a sua eliminação: será concluída na próxima sincronização",
      steps: {
        screen: "Eliminar o cartão",
        label: "Passos da eliminação",
        prepTitle: "A preparar…",
        prepSubtitle: "A verificar o saldo do cartão",
        holdAndroid: "Segure {{name}} contra a parte de trás do telemóvel",
        holdIos: "Segure {{name}} por cima do telemóvel",
        holdSubtitle: "Volta a ficar virgem, depois os seus dados são apagados",
        keepTitle: "Mantenha o cartão no lugar",
        keepSubtitle: "Volta a ficar virgem",
        almostTitle: "Quase pronto",
        almostSubtitle: "Pode afastar o cartão",
        doneSubtitle: "O cartão está virgem: ofereça-o, ou adicione-o como novo",
        notThisTitle: "Não é {{name}}",
        notThisSubtitle: "Nada foi alterado no cartão apresentado",
        notThisCaption:
          "Ou foi reprogramado noutro sítio. Nada foi alterado: aproxime o cartão certo.",
        failedNothing: "Nada foi alterado no cartão",
        failedGoesOn: "Já não paga: « Tentar novamente » conclui a eliminação",
        emptied: "Saldo levantado",
        emptiedTodo: "Verificação do saldo",
        emptiedRunning: "A verificar o saldo",
        emptiedFailed: "Saldo não levantado",
        emptiedCaption: "O cartão está vazio",
        unchecked: "Saldo não verificado",
        uncheckedCaption:
          "A sua eliminação já estava registada: os sats recebidos desde então continuam visíveis em « Cartões »",
        held: "Cartão aproximado",
        heldTodo: "Aproximação do cartão",
        heldRunning: "À espera do cartão",
        heldFailed: "Cartão não reconhecido",
        heldAndroid: "Contra a parte de trás do telemóvel, até à vibração",
        heldIos: "Por cima do telemóvel, até à confirmação",
        blank: "Cartão virgem",
        blankTodo: "Reinicialização do cartão",
        blankRunning: "A reinicializar o cartão",
        blankFailed: "Cartão não reinicializado",
        blankCaption: "Não mexa o cartão",
        erased: "Dados apagados",
        erasedTodo: "Apagamento dos dados",
        erasedRunning: "A apagar os dados",
        erasedFailed: "Dados não apagados",
        erasedCaption: "O seu nome, as suas definições, o seu histórico, o seu endereço Lightning",
        erasedLater: "Apagamento por concluir",
        erasedLaterCaption:
          "Nem todos os relés da sua conta responderam: o apagamento continuará na próxima sincronização",
        lost: "Cartão afastado demasiado cedo",
        lostAndroid:
          "Aproxime-o de novo e mantenha-o no lugar até à vibração: a eliminação retomará onde parou.",
        lostIos:
          "Aproxime-o de novo e mantenha-o no lugar até à confirmação: a eliminação retomará onde parou.",
        cancelled: "Leitura do cartão cancelada",
        failed: "A eliminação falhou: tente novamente",
        noCard: "Não tenho o cartão",
        finish: "Concluir",
        cancel: "Cancelar",
        stateTodo: ": por fazer",
        stateRunning: ": em curso",
        stateDone: ": feito",
        stateFailed: ": falhou",
        stateWarning: ": a verificar"
      }
    },
    drain: {
      intro:
        "Todo o saldo do cartão vai para um endereço lightning, bitcoin ou Spark: escreva-o, cole-o ou digitalize-o. As comissões são tiradas deste saldo.",
      introNoScan:
        "Todo o saldo do cartão vai para um endereço lightning, bitcoin ou Spark: escreva-o ou cole-o. As comissões são tiradas deste saldo.",
      placeholder: "Endereço lightning, bitcoin ou Spark",
      invoice: "Use um endereço lightning, bitcoin ou Spark",
      total: "Saldo do cartão",
      received: "Recebido pelo destinatário",
      feesAbove: "As comissões ultrapassam o saldo do cartão a esta velocidade",
      empty: "Este cartão não contém nada para levantar.",
      quoteFailed:
        "Não foi possível preparar o esvaziamento. Verifique o destinatário e a sua ligação à internet e tente novamente.",
      feesTaken:
        "Foi agora descontada uma comissão da sattle.me: o montante mudou. Verifique-o e confirme novamente.",
      done: "{{amount}} levantados: o cartão está vazio.",
      pending: "Levantamento de {{amount}} a caminho: chegará assim que for concluído.",
      failed: "O levantamento não foi concluído. Verifique o saldo do cartão e tente novamente."
    },
    modifiedPhone: {
      title: "Este telemóvel é menos seguro",
      body: "Parece ter sido modificado (por exemplo, com « root »). Para que este cartão pague sem a sua confirmação, a app guarda neste telemóvel o necessário para o fazer pagar: uma app maliciosa poderia usá-lo para gastar o seu saldo. Mantenha poucos sats neste cartão, ou escolha « Confirmar sempre »."
    },
    erasedFunds: {
      card: {
        body: "{{amount}} chegaram à sua carteira depois de ser eliminado. Esvazie-a para um endereço lightning, bitcoin ou Spark.",
        bodyArriving:
          "{{amount}} chegaram à sua carteira depois de ser eliminado, e {{arriving}} ainda estão a chegar ao seu endereço Bitcoin. Esvazie-a para um endereço lightning, bitcoin ou Spark.",
        arrivingOnly:
          "{{arriving}} estão a chegar ao endereço Bitcoin de um cartão eliminado. Poderá levantá-los quando forem creditados.",
        stoppedBody:
          "Volta a « Cartões », com o seu saldo, quando o adicionar novamente. {{amount}} ficam na sua carteira: sem o cartão, esvazie-a para um endereço lightning, bitcoin ou Spark.",
        stoppedBodyArriving:
          "Volta a « Cartões », com o seu saldo, quando o adicionar novamente. {{amount}} ficam na sua carteira, e {{arriving}} ainda estão a chegar ao seu endereço Bitcoin: sem o cartão, esvazie-a para um endereço lightning, bitcoin ou Spark."
      },
      title: "Chegaram sats a um cartão eliminado",
      titleArriving: "Estão a chegar sats a um cartão eliminado",
      body: "{{amount}} chegaram à sua carteira depois de ser eliminado. Levante-os para o seu saldo principal.",
      bodyArriving:
        "{{amount}} chegaram à sua carteira depois de ser eliminado, e {{arriving}} ainda estão a chegar ao seu endereço Bitcoin. Levante-os para o seu saldo principal.",
      arrivingOnly:
        "{{arriving}} estão a chegar ao endereço Bitcoin de um cartão eliminado. Poderá levantá-los para o seu saldo principal depois de adicionados.",
      returned: "{{amount}} levantados para o seu saldo principal",
      returnPending:
        "Levantamento de {{amount}} enviado: será adicionado ao seu saldo principal assim que for concluído",
      failed: "O levantamento não foi concluído. Verifique a ligação à internet e tente novamente.",
      stoppedTitle: "{{card}}: reprogramação interrompida",
      stoppedBody:
        "Volta a « Cartões », com o seu saldo, quando o adicionar de novo. {{amount}} continuam na sua carteira: sem o cartão, levante-os para o seu saldo principal.",
      stoppedBodyArriving:
        "Volta a « Cartões », com o seu saldo, quando o adicionar de novo. {{amount}} continuam na sua carteira, e {{arriving}} ainda estão a chegar ao seu endereço Bitcoin: sem o cartão, levante-os para o seu saldo principal."
    },
    topUps: {
      title: "Carregamentos em curso",
      track: "Acompanhar os meus carregamentos",
      reading: "A ler os seus carregamentos…",
      none: "Nenhum carregamento em curso",
      foot: "A Mt Pelerin entrega estes carregamentos no cartão. Uma pergunta?",
      unavailable:
        "Não foi possível ler o acompanhamento dos carregamentos. Verifique a sua ligação à internet e tente novamente.",
      row: "{{means}} · {{amount}}",
      means: {
        transfer: "Transferência",
        card: "Cartão bancário",
        unknown: "Carregamento"
      },
      state: {
        awaited: "Transferência aguardada",
        received: "Pagamento recebido · envio em curso",
        delayed: "Entrega adiada",
        review: "Em verificação na Mt Pelerin",
        delivered: "Entregue",
        cancelled: "Cancelado",
        refunding: "Reembolso em curso",
        refunded: "Reembolsado",
        inProgress: "Em curso"
      },
      note: {
        awaited:
          "A Mt Pelerin aguarda a sua transferência. Os dados e a referência a indicar estão na sua página.",
        received: "A Mt Pelerin recebeu o pagamento e está a enviar os sats.",
        delayed: "A Mt Pelerin adiou a entrega: é esperada dentro da semana.",
        review: "A Mt Pelerin está a verificar este carregamento: consulte os seus e-mails.",
        delivered: "A Mt Pelerin entregou os sats neste cartão.",
        cancelled: "A Mt Pelerin cancelou este carregamento.",
        refunding: "A Mt Pelerin está a reembolsar este pagamento.",
        refunded: "A Mt Pelerin reembolsou este pagamento.",
        inProgress: "A Mt Pelerin está a tratar este carregamento."
      },
      detailTitle: {
        transfer: "Carregamento por transferência",
        card: "Carregamento por cartão bancário",
        unknown: "Carregamento"
      },
      ordered: "Encomendado em {{date}}",
      delivered: "Entregue em {{date}}",
      paid: "Pago",
      sats: "Entregue no cartão",
      rate: "Taxa aplicada",
      rateValue: "1 BTC = {{price}}",
      card: "Cartão",
      delivers: "A Mt Pelerin entrega os sats neste cartão.",
      contact: "Uma pergunta, um problema? Escreva para",
      reopen: "Reabrir a página da Mt Pelerin",
      ended: "Carregamentos concluídos",
      endedNone: "Nenhum carregamento concluído recentemente."
    },
    wallet: {
      balance: "Saldo",
      pendingDeposit: "{{amount}} recebidos num endereço Bitcoin, ainda não adicionados ao saldo",
      failed:
        "Não foi possível ler a carteira deste cartão. Verifique a ligação à internet e tente novamente.",
      recharge: "Carregar",
      return: "Levantar para o meu saldo principal",
      rechargeCard: "Carregar <accent>{{name}}</accent>",
      amountField: "Montante",
      rechargeAmount: "Carregar {{amount}}",
      returnAmount: "Levantar {{amount}}",
      copyInvoice: "Copiar a fatura",
      copyAddress: "Copiar o endereço",
      onchainOpenHere:
        "O crédito é feito quando o cartão está aberto em « Cartões », aqui ou no telemóvel.",
      fromMain: "Do meu saldo principal",
      invoice: "Fatura Lightning",
      onchain: "Endereço Bitcoin",
      continue: "Continuar",
      invoiceCreate: "Criar a fatura",
      invoiceDescription: "Carregamento do cartão",
      noFee: "Nenhuma",
      working: "Transferência em curso…",
      recharged: "Cartão carregado com {{amount}}.",
      returned: "{{amount}} levantados para o seu saldo principal.",
      rechargePending:
        "Carregamento de {{amount}} enviado: será adicionado ao saldo do cartão assim que for concluído.",
      returnPending:
        "Levantamento de {{amount}} enviado: será adicionado ao seu saldo principal assim que for concluído.",
      nothingToReturn: "Este cartão não contém nada para levantar.",
      prepareFailed:
        "Não foi possível preparar a transferência: nada saiu. Verifique a ligação à internet e tente novamente.",
      transferFailed:
        "A transferência não foi concluída. Verifique a ligação à internet e tente novamente: só sairá uma vez.",
      transferRefused: "A transferência falhou. Verifique os saldos antes de recomeçar.",
      receiveFailed:
        "Não foi possível criar o endereço ou a fatura. Verifique a ligação à internet e tente novamente.",
      invoiceHint: "Pagável uma única vez, a partir de qualquer carteira Lightning, até {{date}}.",
      readingMain: "A ler o seu saldo principal…",
      otherWallet: "Outra carteira",
      meansIntro: "Como quer adicionar sats ao cartão?",
      bankTransfer: "Transferência",
      bankTransferCaption: "Com a Mt Pelerin · os sats chegam em 1 a 2 dias úteis",
      bankCard: "Cartão bancário",
      bankCardCaption: "Com a Mt Pelerin · os sats chegam em poucos minutos",
      anyWallet: "Carteira bitcoin",
      anyWalletCaption: "Endereço Lightning do cartão, fatura Lightning ou endereço Bitcoin",
      bankTransferPage:
        "Faz a encomenda na página da Mt Pelerin, o nosso parceiro suíço, que lhe dá os dados da transferência.",
      bankTransferDelay:
        "Os sats chegam a este cartão quando a transferência é recebida, geralmente em 1 a 2 dias úteis. Guarde este cartão até lá.",
      bankCardPage: "Paga na página da Mt Pelerin, o nosso parceiro suíço.",
      bankCardDelay: "Os sats chegam a este cartão poucos minutos após o pagamento.",
      bankCardIdentity: "A Mt Pelerin pede-lhe que verifique a sua identidade.",
      bankContact:
        "A Mt Pelerin mostra as suas taxas antes do pagamento e entrega os sats. Uma pergunta, um problema?",
      bankOpen: "Continuar na Mt Pelerin",
      bankOpened: "Termine a compra na página da Mt Pelerin.",
      bankDone: "Concluído",
      bankReopen: "Reabrir a página da Mt Pelerin",
      bankFailed: "Não foi possível preparar a ligação para a Mt Pelerin.",
      bankFailedBody: "Verifique a sua ligação à internet e tente novamente.",
      bankPhone: "O seu número já está preenchido na página: falta apenas o código SMS.",
      bankTrack: "Acompanhar os meus carregamentos",
      bankTracked:
        "Acompanhamento ativado: um carregamento em curso aparece por baixo do saldo do cartão.",
      confirmRecharge: "Confirmar o carregamento",
      mainAvailable: "{{amount}} disponíveis",
      change: "Alterar",
      mainShort: "O seu saldo principal não cobre este montante",
      mainUnread:
        "Não foi possível ler o seu saldo principal. Tente novamente dentro de instantes.",
      unit: "Unidade",
      addressNote:
        "O endereço Lightning permanente do cartão: partilhe-o, o montante enviado é adicionado ao saldo do cartão.",
      orAnyWallet: "ou a partir de qualquer carteira",
      share: "Partilhar",
      invoiceWaiting: "A aguardar o pagamento…",
      invoiceExpired: "Fatura expirada",
      invoiceExpiredNote: "Não foi paga antes de {{date}}: já ninguém a pode pagar.",
      newInvoice: "Nova fatura",
      onchainConfirmations:
        "O que enviar é adicionado ao saldo do cartão após 1 a 3 confirmações, até cerca de trinta minutos.",
      onchainFee: "Taxa: {{fee}} no máximo, deduzida. Se a rede pedir mais, o crédito aguarda.",
      onchainOpen: "O crédito é feito quando abre o cartão em « Cartões ».",
      toMain: "Para o meu saldo principal",
      fromCard: "Do cartão {{name}} · {{amount}}",
      cardHoldsOnly: "O cartão só contém {{amount}}",
      allOf: "Todo o saldo do cartão · {{fiat}}",
      wholeBalance: "Todo o saldo do cartão",
      partOf: "{{fiat}} · ficarão {{left}} no cartão",
      partOfSats: "Ficarão {{left}} no cartão",
      emptyCard: "Esvaziar o cartão",
      rowFrom: "De",
      rowTo: "Para",
      rowFee: "Taxa",
      rowAfter: "Saldo do cartão depois",
      mainBalance: "O meu saldo principal",
      confirmPasskey: "Confirmar com a minha passkey",
      copy: "Copiar",
      copied: "Copiado",
      copyFailed: "Não foi possível copiar"
    },
    payees: {
      approved: "Aprovados para este cartão",
      approvedCount: "$t(cards.payees.approved) · {{count}}",
      changeMode: "Mudar de modo",
      modeBox: {
        automatic: {
          title: "Modo: automático",
          caption: "Cada tap válido é pago, dentro dos limites"
        },
        approved: {
          title: "Modo: comerciantes aprovados",
          caption: "Nos outros, o seu telefone pede-lhe que confirme"
        },
        confirm: {
          title: "Modo: confirmar sempre",
          caption: "Cada pagamento aguarda a sua confirmação"
        }
      },
      changeLabel: "Mudar o modo de confirmação de {{name}}",
      approveNote:
        "Para adicionar um, assinale «$t(card.payment.approve)» quando confirmar um pagamento nele.",
      removeLabel: "Retirar {{name}} dos comerciantes aprovados",
      payments_one: "{{count}} pagamento",
      payments_other: "{{count}} pagamentos",
      paymentsRecent_one: "{{count}} pagamento em 90 dias",
      paymentsRecent_other: "{{count}} pagamentos em 90 dias",
      itsName: "O seu nome",
      itsNode: "O seu nó",
      nodeNote:
        "Aprovado pelo seu nó Lightning: se este nó for partilhado (Spark, Wallet of Satoshi, Strike…), todos os seus outros utilizadores também são pagos sem confirmação, dentro dos limites do cartão.",
      approvedAs: "Aprovado com o nome",
      approvedOnLabel: "Aprovado em",
      paymentsLabel: "Pagamentos",
      paymentsValue_one: "{{count}}, por {{amount}}",
      paymentsValue_other: "{{count}}, por {{amount}}",
      paymentsValueRecent_one: "{{count}} em 90 dias, por {{amount}}",
      paymentsValueRecent_other: "{{count}} em 90 dias, por {{amount}}",
      modesLabel: "Modo de confirmação dos pagamentos",
      recommended: "Recomendado",
      confirmPasskey: "Confirmar com a minha passkey",
      modes: {
        automatic: {
          title: "Automático",
          body: "Cada toque válido é pago, dentro dos limites do cartão. O comerciante é mostrado, sem controlo."
        },
        approved: {
          title: "Comerciantes aprovados",
          body: "Pago sem confirmação num comerciante identificado que aprovou; nos outros, o seu telefone pede-lhe que confirme."
        },
        confirm: {
          title: "Confirmar sempre",
          body: "Cada pagamento aguarda a sua confirmação."
        }
      },
      approvedEmpty: "Nenhum comerciante aprovado",
      approvedEmptyLead:
        "Quando confirmar um pagamento com este cartão, assinale «$t(card.payment.approve)»: os seus próximos pagamentos sairão sem confirmação.",
      approvedOn: "aprovado em {{date}}",
      nameField: "O seu nome para este comerciante",
      nameHint: "Só para si. Se o deixar vazio, volta o nome declarado pelo comerciante.",
      remove: "Retirar dos comerciantes aprovados",
      removeHint:
        "Ser-lhe-á pedida a sua passkey. Os próximos pagamentos voltarão a pedir a sua confirmação.",
      saveFailed: "Não foi possível guardar a alteração. Tente novamente.",
      pending: {
        phone:
          "Guardado neste telemóvel, ainda não nos relés da sua conta: os seus outros dispositivos ainda não o veem.",
        web: "Ainda não guardado nos relés da sua conta: esta alteração perde-se se sair da página."
      },
      failed: {
        newerApp:
          "Uma versão mais recente da app guardou os seus comerciantes aprovados. Atualize a app: até lá, os seus cartões não pagam.",
        unreachable:
          "Os relés da sua conta não responderam: os seus comerciantes aprovados não podem ser mostrados.",
        failed: "Não foi possível ler os seus comerciantes aprovados."
      }
    },
    probe: {
      group: "Testes (staging)",
      row: "Teste da extensão iOS",
      title: "Teste da extensão iOS",
      noPointOfSale:
        "Este teste paga o endereço Lightning da conta: uma conta só de cartões não tem nenhum.",
      unavailable: "Este teste só existe na app de staging, no iPhone.",
      intro:
        "Mede se um cartão consegue pagar a partir de uma notificação, com a app fechada. A extensão usa a sua própria carteira de teste, nunca a da sua conta: guarda apenas alguns sats.",
      how: "Depois de iniciar um teste, bloqueie o telefone: o resultado aparece na notificação e depois aqui. As notificações têm de estar permitidas.",
      launchGroup: "Iniciar um teste",
      profile: "Configuração do SDK",
      profiles: {
        light: "Leve",
        standard: "Padrão"
      },
      modes: {
        sync: "Sincronizar",
        receive: "Receber 100 sats",
        pay: "Pagar 1 sat ao seu endereço",
        engine: "Motor JS (sem pagamento)",
        runtime: "Runtime JS (rede, dados)",
        enginePay: "Motor JS: pagar 1 sat"
      },
      balance: "Saldo da carteira de teste, lido no último teste: {{sats}} sats",
      sent: "Notificação de teste enviada",
      failed: {
        unavailable: "Este telefone não tem a extensão de notificações",
        noApiKey: "Esta versão da app não tem chave API da Breez",
        storage: "Não foi possível preparar a carteira de teste",
        notifications: "Permita as notificações para iniciar um teste",
        pushToken: "Sem token de notificação: a rede, ou faltam as credenciais APNs na build",
        invoice: "O seu endereço Lightning não deu nenhuma fatura",
        push: "O serviço de notificações da Expo recusou o envio",
        unexpected: "Não foi possível iniciar o teste"
      },
      notification: {
        title: "Teste da extensão",
        body: "Se este texto continuar visível, a extensão não processou a notificação."
      },
      cardText: {
        group: "Notificação de um pagamento com cartão",
        intro:
          "Envia a este telefone a notificação de um pagamento com cartão, como o relay: o título deve aparecer no idioma do iPhone. «sattle.me»: a extensão não a processou.",
        launch: "Enviar uma notificação de cartão",
        sent: "Notificação de cartão enviada"
      },
      resultsGroup: "Resultados",
      empty: "Ainda nenhum teste.",
      outcome: {
        waiting: "Em espera",
        none: "Sem resultado",
        running: "Em curso ({{step}})",
        stopped: "Interrompido ({{step}})",
        ok: "Concluído",
        failed: "Falhou ({{step}})",
        expired: "Tempo esgotado ({{step}})"
      },
      peak: "pico {{mb}} MB",
      limit: "limite ≈ {{mb}} MB",
      seconds: "{{s}} s",
      copyInvoice: "Copiar a fatura",
      invoiceCopied: "Fatura copiada: pague-a em « Enviar »",
      copy: "Copiar os resultados",
      copied: "Resultados copiados",
      copyFailed: "A cópia falhou",
      clear: "Apagar os resultados"
    },
    wakes: {
      row: "Registo de despertares (Android)",
      title: "Registo de despertares",
      unavailable: "Este registo só existe na app de staging, no Android.",
      intro:
        "Cada vez que o relay de um cartão acordou este telefone, com a app fechada ou em segundo plano: quando chegou e até onde foi o pagamento. Nem montante, nem comerciante, nem fatura.",
      how: "Para testar: deslize a app para fora das apps recentes (sem forçar a paragem), bloqueie o telefone, aproxime o cartão de uma caixa e depois volte aqui e copie o registo.",
      group: "Despertares",
      empty: "Ainda nenhum despertar.",
      outcome: {
        running: "Em curso ({{step}})",
        stopped: "Interrompido ({{step}})",
        notTaken: "Ignorado",
        paid: "Pago",
        pending: "Enviado, não confirmado",
        declined: "Recusado pelo titular",
        failed: "Falhou ({{reason}})",
        letGo: "Abandonado ({{step}})",
        ended: "Terminado ({{step}})"
      },
      received: "tarefa iniciada {{s}} s após a receção",
      js: "JS iniciado {{s}} s antes",
      silence: "silêncio mais longo {{s}} s",
      copy: "Copiar o registo",
      copied: "Registo copiado",
      copyFailed: "Não foi possível copiar",
      clear: "Apagar o registo",
      newer: "Este registo foi escrito por uma versão mais recente da app.",
      failed: "Não foi possível ler o registo."
    },
    socket: {
      group: "Ligação permanente",
      row: "Ligação permanente",
      caption: {
        on: "Ativa",
        off: "Desativada"
      },
      intro:
        "O telefone mantém a sua própria ligação ao relay dos seus cartões: um pagamento com cartão acorda-o com a app fechada. Está ativa por predefinição e gasta alguma bateria. Desativada, os seus cartões só pagam com a app aberta.",
      noRelay: "Nenhum relay dos seus cartões oferece ainda esta ligação.",
      state: {
        connecting: "a ligar…",
        open: "ligada",
        waiting: "em espera",
        stopped: "parada"
      },
      since: "desde {{time}}",
      lastMessage: "última mensagem há {{s}} s",
      opened_one: "{{count}} ligação",
      opened_other: "{{count}} ligações",
      failures_one: "{{count}} quebra",
      failures_other: "{{count}} quebras",
      lastFailure: "última quebra: {{code}}",
      wakes_one: "{{count}} despertar",
      wakes_other: "{{count}} despertares",
      battery: {
        applied: "A otimização da bateria aplica-se à app: o Android pode cortar a ligação.",
        exempt: "A otimização da bateria está desativada para a app.",
        settings: "Definições de bateria"
      },
      notice: {
        shown:
          "O Android mostra uma notificação enquanto a ligação está ativa. Para a ocultar, desative «Ligação dos cartões» nas definições que se abrem: a ligação continua.",
        hidden: "Notificação oculta: a ligação continua.",
        hide: "Ocultar a notificação",
        settings: "Definições da notificação"
      },
      service: {
        running: "Serviço ativo (iniciado: {{reason}})",
        stopped: "Serviço parado",
        error: "Não foi possível iniciar o serviço ({{code}})",
        task: "Despertar não entregue à app ({{code}})"
      },
      failed: "Não foi possível alterar a ligação permanente",
      notification: {
        channel: "Ligação dos cartões",
        title: "Pagamentos com cartão ativados",
        text: "Ligado ao relay dos seus cartões para pagar com a app fechada",
        stop: "Parar"
      }
    },
    fee: {
      title: "Comissão da sattle.me: {{fee}}",
      scope: "Sobre o que o cartão recebe de outra carteira.",
      scopeFrom: "Sobre o que o cartão recebe de outra carteira, a partir de {{date}}.",
      freeFromBalance: "Gratuito a partir do seu saldo principal."
    }
  },
  pos: {
    title: "Ponto de venda",
    subtitle: "Receba bitcoin na sua conta, rapidamente.",
    addNote: "Adicionar uma nota",
    editNote: "Editar a nota «{{note}}»",
    charge: "Cobrar",
    keyboardHint: "As teclas do teclado também funcionam.",
    deleteKey: "Apagar",
    satsLabel: "{{sats}} sats",
    rateLoading: "A carregar o preço do bitcoin…",
    rateUnavailable: "Preço do bitcoin indisponível. Verifique a sua ligação à internet.",
    suspended: {
      owner: "Recebimentos suspensos: verifique as suas 12 palavras",
      member: "Recebimentos suspensos: o titular da conta tem de verificar as suas 12 palavras"
    },
    currency: {
      title: "Moeda da caixa",
      change: "Mudar de moeda: {{currency}}",
      reference: "Moeda de referência",
      recent: "Recentes",
      others: "Outras moedas",
      sats: "Sats",
      btc: "Bitcoin"
    },
    share: "Partilhar o pedido de pagamento",
    shareLink: {
      button: "Partilhar",
      hint: "Envia o pedido de pagamento ao cliente.",
      copiedTitle: "Link copiado",
      copied: "Cole-o numa mensagem para o cliente.",
      publishFailedTitle: "Link não publicado",
      shareFailedTitle: "Link não partilhado",
      publishFailed:
        "Não foi possível pôr o link online: o cliente não o encontraria. Verifique a sua ligação à internet e partilhe-o novamente.",
      shareFailed: "Não foi possível partilhar o link. Tente novamente."
    },
    backToPos: "Voltar ao ponto de venda",
    expiresIn: "Expira em",
    waiting: "A aguardar o pagamento",
    creating: "A criar o pedido…",
    checking: "A verificar o pagamento em Bitcoin…",
    checkingPayment: "A verificar o pagamento…",
    lateCheck: {
      title: "Pedido expirado",
      body: "Um pagamento enviado no último segundo ainda pode chegar.",
      endsIn: "A verificação termina em"
    },
    // A payment whose check lasts.
    settling: {
      title: "Pagamento recebido, em verificação",
      body: "A verificação está a demorar mais do que o previsto. Continua sozinha."
    },
    updatingRate: "A atualizar para a taxa desta hora…",
    code: {
      label: "Código mostrado",
      lightning: "Lightning",
      both: "Unificado",
      onchain: "Bitcoin"
    },
    orContactless: "ou sem contacto",
    networks: {
      scan: "Leia com a sua carteira",
      lightning: "Lightning",
      bitcoin: "Bitcoin",
      or: "ou"
    },
    onchainUnavailable: {
      title: "Bitcoin onchain indisponível para esta venda",
      explorer:
        "{{explorer}} não conseguiu verificar o endereço Bitcoin a tempo. O cliente pode pagar via Lightning.",
      pool: "Este dispositivo não tem nenhum endereço Bitcoin pronto. Prepara novos a cada desbloqueio com a sua passkey, com ligação à internet. O cliente pode pagar via Lightning.",
      lot: "Este dispositivo não tem nenhum endereço Bitcoin disponível. O proprietário dá-lhe novos ao desbloquear a própria app com a passkey, com ligação à internet. O cliente pode pagar via Lightning."
    },
    note: {
      label: "Nota do pagamento",
      placeholder: "Mesa 12"
    },
    boltcard: {
      approach: "Ou aproxime o cartão BoltCard",
      button: "BoltCard",
      alert: "Aproxime o cartão BoltCard da parte de cima do telemóvel.",
      paying: "Pagamento com cartão em curso…",
      sent: "Pagamento com cartão enviado, a aguardar confirmação…",
      refusal: {
        refused: "Cartão recusado",
        interrupted: "Pagamento com cartão interrompido",
        unread: "Cartão não lido",
        noReason: "O serviço do cartão não indicou nenhum motivo.",
        noReasonNext: "Apresente o cartão novamente.",
        outOfRange: "O montante está fora dos limites do cartão.",
        noAnswer: "O serviço do cartão não respondeu.",
        noAnswerNext: "Apresente o cartão novamente.",
        unreadable: "Este não é um cartão de pagamento que possa ser lido aqui.",
        unreadableNext: "Apresente-o novamente.",
        bankCardHint: "Para um cartão bancário, toque em «Tap to Pay no iPhone».",
        nfcRefused: "NFC não permitido",
        nfcRefusedWhy: "O navegador não permite o NFC para este site.",
        nfcRefusedNext:
          "Toque novamente em «BoltCard» e aceite o pedido. Se nada for pedido, permita o NFC para este site nas definições do navegador.",
        nfcOff: "NFC desativado",
        nfcOffWhy: "O NFC do telemóvel está desativado.",
        nfcOffNext: "Ative-o nas definições do telemóvel e depois toque novamente em «BoltCard».",
        nfcUnavailable: "Leitura NFC indisponível",
        nfcUnavailableWhy: "O leitor NFC não arrancou.",
        nfcUnavailableNext: "Tente novamente.",
        showCode: "Mostrar o código"
      }
    },
    phoneTap: {
      button: "Lightning sem contacto",
      buttonShort: "Lightning",
      starting: "Um momento…",
      approach: "Aproxime o telemóvel do cliente",
      read: "Pedido lido: o cliente confirma no telemóvel…",
      back: "Ler um BoltCard",
      failedTitle: "Lightning sem contacto indisponível",
      failed: "Tente novamente."
    },
    paid: {
      pill: "Recebido",
      line: "Lightning · {{time}}",
      onchainLine: "Bitcoin · {{time}}",
      mixedLine: "Bitcoin + Lightning · {{time}}"
    },
    accepted: {
      notice: "O proprietário aceitou o montante recebido: a venda está paga."
    },
    unconfirmed: {
      pill: "Em confirmação",
      notice:
        "O cliente pagou. A rede ainda tem de confirmar a transação, conte cerca de trinta minutos."
    },
    underpaid: {
      rest: "Resto",
      received: "Recebido",
      restToPay: "Falta pagar",
      // The accessible name of a transaction's link on the chain card (UnderpaidChain).
      txLink: "Ver a transação {{txid}} em {{explorer}}"
    },
    underpaidEnded: {
      pill: "Pagamento incompleto",
      missing: "Em falta",
      received: "Pagamentos recebidos",
      confirmed: "Confirmada",
      confirming: "Em confirmação · {{done}}/{{required}}",
      notice: "O prazo para pagar terminou: faltam {{missing}} sats."
    },
    expired: {
      pill: "Expirado",
      notice: "O cliente não pagou no prazo. Nada foi cobrado.",
      recreate: "Criar o pedido novamente"
    },
    disputed: {
      pill: "Pagamento a verificar",
      notice:
        "Foi recebido um pagamento, mas outra venda também o reclama. Não peça um novo pagamento: verifique-o em «$t(navigation.destinations.wallet)».",
      noticeMember:
        "Foi recebido um pagamento, mas outra venda também o reclama. Não peça um novo pagamento: o titular da conta verifica-o em «$t(navigation.destinations.wallet)»."
    },
    failed: {
      network:
        "Não foi possível criar o pedido de pagamento. Verifique a sua ligação à internet e tente novamente.",
      relays:
        "Os relays da sua conta não confirmaram o registo. Tente novamente dentro de momentos; se continuar, verifique-os em $t(navigation.destinations.settings) › $t(settings.groups.network).",
      relaysMember:
        "Os relays da sua conta não confirmaram o registo. Tente novamente dentro de momentos; se continuar, avise o titular da conta.",
      invalid: "O serviço de pagamento respondeu de forma inesperada. Tente novamente.",
      limits: "Este montante não pode ser cobrado: apenas entre {{min}} e {{max}} sats.",
      onchainOnly: {
        none: "Acima de {{max}} sats, este montante só pode ser pago onchain, e os pagamentos onchain estão desativados.",
        explorer:
          "Acima de {{max}} sats, este montante só pode ser pago onchain, e {{explorer}} não conseguiu verificar o endereço Bitcoin a tempo. Tente novamente.",
        pool: "Acima de {{max}} sats, este montante só pode ser pago onchain, e este dispositivo não tem nenhum endereço Bitcoin pronto. Prepara novos a cada desbloqueio com a sua passkey, com ligação à internet.",
        lot: "Acima de {{max}} sats, este montante só pode ser pago onchain, e este dispositivo não tem nenhum endereço Bitcoin disponível. O proprietário dá-lhe novos ao desbloquear a própria app com a passkey, com ligação à internet.",
        error:
          "Acima de {{max}} sats, este montante só pode ser pago onchain, e não foi possível ler o endereço Bitcoin deste dispositivo. Tente novamente."
      },
      retry: "Tentar novamente"
    },
    // The keypad or the articles: the header's segmented control.
    mode: {
      label: "Modo de introdução",
      amount: "Montante",
      articles: "Artigos",
      scan: "Ler"
    },
    articles: {
      hint: "Toque num artigo para o adicionar",
      // Without articles, on the owner's device only (ArticlesPad.tsx).
      empty: {
        reading: "A ler os seus artigos…",
        unreadableTitle: "Artigos ainda não lidos",
        unreadableBody:
          "Não foi possível ler os seus artigos. Verifique a ligação à internet: serão lidos de novo dentro de alguns minutos.",
        noneTitle: "Ainda sem artigos",
        noneBody:
          "Adicione os seus artigos em «$t(navigation.destinations.articles)»: aparecerão aqui.",
        noneBodyScan:
          "Leia um produto com «$t(pos.mode.scan)» para o criar, ou adicione os seus artigos em «$t(navigation.destinations.articles)»."
      },
      tile: "{{name}}, {{price}}",
      add: "Adiciona um ao cesto",
      inBasket_one: "{{count}} no cesto",
      inBasket_other: "{{count}} no cesto"
    },
    basket: {
      title: "Cesto",
      open: "Ver o cesto",
      charge_one: "Cobrar · {{count}} artigo",
      charge_other: "Cobrar · {{count}} artigos",
      total: "Total",
      empty: "O cesto está vazio.",
      tooLarge: "O total ultrapassa o montante máximo de uma cobrança.",
      scanMore: "Ler mais artigos",
      less: "Diminuir a quantidade de {{name}}",
      more: "Aumentar a quantidade de {{name}}",
      quantity_one: "Quantidade: {{count}}",
      quantity_other: "Quantidade: {{count}}"
    },
    // The scan of the point of sale: the camera, the article read last, the basket.
    scan: {
      aim: "Aponte para o código de barras de um artigo",
      lead: "Cada artigo lido é adicionado ao total.",
      converted: "Preço: {{price}}, convertido",
      unknown: {
        title: "Código de barras desconhecido",
        body: "Nenhum dos seus artigos tem este código. Nada foi adicionado."
      },
      // A code read before the catalogue was (ScanPad.tsx): nothing can be told of it.
      notRead: {
        title: "Artigos ainda não lidos",
        body: "Não foi possível procurar este código. Nada foi adicionado: leia-o de novo dentro de instantes."
      }
    }
  },
  receipts: {
    print: "Imprimir o recibo",
    printAgain: "Reimprimir o recibo",
    printing: "A imprimir…",
    printed: "Recibo impresso",
    retry: "Tentar novamente",
    openSettings: "Abrir as definições",
    stillPaid: "A venda está paga.",
    ticket: {
      takenBy: "Cobrado por {{name}}",
      duplicate: "Duplicado",
      test: "Recibo de teste",
      rate: "1 BTC = {{price}}",
      lightning: "Lightning",
      bitcoin: "Bitcoin",
      mixed: "Lightning e Bitcoin",
      card: "Cartão bancário",
      cardNumber: "Cartão",
      application: "Aplicação",
      aid: "AID",
      authorization: "Código de autorização",
      response: "Resposta",
      reference: "Referência",
      // Under the QR code of the sale's page.
      page: "Ver este pagamento online",
      thanks: "Obrigado"
    },
    failures: {
      paper: { title: "Sem papel", text: "Coloque um rolo novo e tente novamente." },
      cover: { title: "Tampa aberta", text: "Feche a tampa da impressora e tente novamente." },
      overheated: {
        title: "Impressora demasiado quente",
        text: "Deixe-a arrefecer alguns minutos e tente novamente."
      },
      unreachable: {
        title: "A impressora não responde",
        text: "Verifique se está ligada e tente novamente.",
        network: "Verifique se está ligada e na mesma rede."
      },
      busy: {
        title: "Impressora ocupada",
        text: "Aguarde o fim do recibo em curso e tente novamente."
      },
      bluetoothOff: { title: "Bluetooth desativado", text: "Ative-o e tente novamente." },
      bluetoothDenied: {
        title: "Acesso a dispositivos próximos recusado",
        text: "Autorize-o nas definições do Android e tente novamente."
      },
      unknown: { title: "O recibo não saiu", text: "Verifique a impressora e tente novamente." }
    },
    settings: {
      printer: "Impressora de recibos",
      builtIn: "Impressora integrada",
      builtInCaption: "{{maker}} · papel de {{width}} mm",
      checking: "A verificar a impressora…",
      ready: "Pronta",
      error: "Erro",
      bluetooth: "Impressora Bluetooth",
      bluetoothHint: "Já associada a este dispositivo",
      bluetoothCaption: "Bluetooth · {{width}} mm",
      changeDevice: "Mudar de dispositivo",
      network: "Impressora de rede",
      networkHint: "Pelo seu endereço IP",
      networkCaption: "Papel de {{width}} mm",
      address: "Endereço",
      system: "Impressão do sistema",
      systemHint: "A janela de impressão do dispositivo",
      systemInUse: "A janela de impressão do dispositivo abre para cada recibo",
      none: "Nenhuma impressora",
      noneCaption: "Escolha como imprimir os seus recibos",
      disable: "Não imprimir",
      another: "Usar outra impressora",
      choose: "Escolher uma impressora",
      paper: "Largura do papel",
      millimetres: "{{width}} mm",
      auto: "Impressão automática",
      autoCaption: "Assim que uma venda é paga",
      test: "Recibo de teste",
      testAction: "Imprimir",
      tested: "Recibo de teste impresso",
      saveFailed: "Esta escolha não foi guardada neste dispositivo. Tente novamente.",
      devices: "Dispositivos associados",
      devicesHint: "Escolha a sua impressora de recibos.",
      androidBluetooth: "Definições de Bluetooth do Android",
      noDevice: "Nenhum dispositivo associado",
      noDeviceHint: "Associe a impressora nas definições de Bluetooth do Android e volte aqui.",
      bluetoothOff: "Ative-o para ver a sua impressora.",
      bluetoothDenied: "Autorize-o nas definições do Android para ver a sua impressora.",
      networkTitle: "Endereço da impressora",
      networkText: "A impressora e este dispositivo têm de estar na mesma rede.",
      host: "Endereço IP ou nome",
      hostInvalid: "Endereço inválido",
      port: "Porta",
      portInvalid: "Porta inválida",
      portHint: "{{port}} para quase todas as impressoras de recibos."
    }
  },
  paymentLink: {
    // The page's footer: sattle.me's logo after common.poweredBy, a link to its site.
    poweredBySattle: "Powered by sattle.me",
    // The page's switch of theme, in its header: what it does.
    themeToDark: "Mudar para o tema escuro",
    themeToLight: "Mudar para o tema claro",
    payableUntil: "Pagável até {{date}}",
    loading: "A carregar o pedido de pagamento…",
    updatingRate: "A atualizar para a taxa desta hora…",
    openWallet: "Abrir a minha carteira",
    copyInvoice: "Copiar a fatura",
    copied: "Fatura copiada",
    copyFailed: "Não foi possível copiar a fatura. Abra-a na sua carteira ou leia o código.",
    retry: "Tentar novamente",
    notFound: {
      title: "Pedido não encontrado",
      notice: "Este pedido de pagamento não existe ou expirou. Peça um novo link ao comerciante.",
      invalid:
        "Este link está incompleto. Verifique se foi copiado por inteiro ou peça um novo ao comerciante."
    },
    unreachable: {
      title: "Sem ligação",
      notice:
        "Não foi possível carregar o pedido de pagamento. Verifique a sua ligação à internet e tente novamente."
    },
    failed: {
      title: "Pedido indisponível",
      notice:
        "O serviço de pagamento do comerciante não conseguiu criar a fatura. Tente novamente dentro de instantes ou peça um novo link ao comerciante.",
      onchainOnly:
        "Este montante só pode ser pago onchain, e este pedido não propõe nenhum endereço Bitcoin. Peça a {{business}} outro meio de pagamento."
    },
    copyAddress: "Copiar o endereço",
    addressCopied: "Endereço copiado",
    addressCopyFailed:
      "Não foi possível copiar o endereço. Abra-o na sua carteira ou leia o código.",
    amountCopied: "Montante copiado",
    amountCopyFailed:
      "Não foi possível copiar o montante. Abra o pedido na sua carteira ou leia o código.",
    receipt: {
      invoice: "Fatura Lightning",
      address: "Endereço Bitcoin",
      amount: "Montante",
      copyAmount: "Copiar o montante",
      invoiceCopied: "Copiada",
      addressCopied: "Copiado",
      amountCopied: "Copiado",
      unit: "Unidade: {{unit}}, mudar para {{next}}"
    },
    unconfirmed: {
      notice:
        "O seu pagamento foi enviado. A rede ainda tem de confirmar a transação, conte cerca de trinta minutos. Pode fechar esta página."
    },
    underpaid: {
      notice:
        "O seu pagamento ({{received}} sats) não cobre o valor total. Pague o resto via Lightning ou Bitcoin.",
      noticeLightning:
        "O seu pagamento ({{received}} sats) não cobre o valor total. Pague o resto via Lightning."
    },
    underpaidEnded: {
      notice:
        "O prazo para pagar terminou: o seu pagamento ({{received}} sats) não cobre o valor total, faltam {{missing}} sats. Contacte {{business}} para a diferença."
    },
    details: {
      title: "Detalhes do pagamento",
      business: "Beneficiário",
      method: "Método",
      methods: {
        lightning: "Lightning",
        onchain: "Bitcoin",
        mixed: "Bitcoin + Lightning",
        card: "Cartão bancário"
      },
      createdAt: "Criada em",
      transaction: "Transação",
      transactionNumber: "Transação {{number}}",
      confirmations_one: "{{count}} confirmação de {{required}}",
      confirmations_other: "{{count}} confirmações de {{required}}",
      confirmed: "Confirmada",
      paidAt: "Paga em"
    },
    // The merchant's domain, proven (src/lib/domain-proof/): by the QR codes and in the details.
    contact: {
      question: "Alguma questão? Contacte {{business}}",
      questionAlone: "Alguma questão?",
      email: "Escrever para {{address}}",
      web: "Abrir {{host}}"
    },
    domain: {
      verified: "Domínio verificado",
      label: "Domínio verificado: {{domain}}",
      info: "O que é um domínio verificado?",
      checkedNow: "Verificado agora pelo seu dispositivo",
      explanation:
        "O proprietário de {{domain}} associou esta conta de pagamento ao seu nome de domínio. O seu dispositivo acabou de o verificar sozinho, junto de serviços DNS públicos, sem passar pela sattle.me.",
      caution:
        "Isto prova o controlo do domínio, não a identidade da empresa: confirme que é mesmo o site do comércio que está a pagar."
    },
    paid: {
      pill: "Pago",
      notice: "{{business}} recebeu o seu pagamento.",
      continue: "Continuar para {{host}}"
    },
    accepted: {
      notice: "{{business}} aceitou o montante recebido: o seu pagamento está regularizado."
    },
    expired: {
      pill: "Expirado",
      notice:
        "O prazo para pagar terminou e não foi recebido nenhum pagamento. Peça um novo link a {{business}}."
    },
    canceled: {
      pill: "Anulada",
      notice:
        "{{business}} anulou este pedido de pagamento: não o pague. Peça uma nova ligação a {{business}}."
    },
    disputed: {
      pill: "A verificar",
      notice:
        "O seu pagamento foi recebido. {{business}} ainda tem de o verificar: não pague uma segunda vez e contacte {{business}} se necessário."
    },
    checkout: {
      newer: {
        title: "Página a atualizar",
        notice:
          "Este link de pagamento tem um formato mais recente do que esta página. Recarregue a página, ou atualize a app, e abra o link novamente."
      },
      continue: "Continuar",
      redirectTo: "Redirecionamento para {{target}}",
      unconfirmed: {
        notice:
          "O seu pagamento foi enviado. A rede ainda tem de confirmar a transação, conte cerca de trinta minutos."
      },
      underpaid: {
        notice:
          "O seu pagamento ({{received}} sats) não cobre o valor total. Pague o resto via Bitcoin, para o mesmo endereço."
      },
      expired: {
        notice:
          "O prazo de pagamento terminou e não foi recebido nenhum pagamento. Volte à loja de {{business}} para pedir um novo.",
        late: "O prazo de pagamento terminou: um pagamento chegou depois do fim e não conta para esta encomenda. Contacte {{business}}."
      }
    },
    payByCard: "Pagar com cartão",
    cardSent: {
      pill: "Pagamento com cartão enviado",
      notice: "O comerciante ainda tem de o confirmar."
    },
    cardPaid: {
      pill: "Pago com cartão"
    },
    page: {
      loading: "A carregar a página de pagamento…",
      pay: "Pagar",
      preparing: "A preparar o pagamento",
      tooLow: "O montante mínimo é de {{amount}}.",
      tooHigh: "Montante demasiado alto de momento: {{amount}} no máximo.",
      payFailed:
        "Não foi possível preparar o pagamento. Verifique a sua ligação à internet e tente novamente.",
      message: {
        add: "Adicionar uma mensagem",
        edit: "Editar a mensagem «{{note}}»",
        label: "Mensagem para o comerciante",
        placeholder: "Encomenda 1042"
      },
      receipt: {
        copy: "Copiar o link do recibo",
        share: "Partilhar o link do recibo",
        copied: "Link copiado",
        copyFailed: "Não foi possível copiar o link. Tente novamente.",
        hint: "Guarde este link: é a sua prova de pagamento."
      },
      removed: {
        title: "Esta página já não está ativa",
        notice:
          "{{business}} desativou esta página de pagamento: já não permite pagar. Peça um novo link ao comerciante."
      },
      suspended: {
        title: "Pagamento indisponível",
        notice:
          "{{business}} não aceita pagamentos de momento. Tente novamente mais tarde ou contacte o comerciante."
      },
      notFound: {
        title: "Página não encontrada",
        notice:
          "Esta página de pagamento não existe ou o link está incompleto. Peça um novo link ao comerciante."
      },
      unreachable:
        "Não foi possível carregar a página de pagamento. Verifique a sua ligação à internet e tente novamente."
    },
    cardReturn: {
      title: "Acompanhe o seu pagamento com cartão",
      notice:
        "Se pagou na página da Stripe, o seu pagamento está feito. Volte a abrir o link do comerciante para acompanhar a confirmação."
    }
  },
  appLock: {
    title: "App bloqueada",
    body: "Use a biometria deste dispositivo para a abrir.",
    unlock: "Desbloquear",
    prompt: "Desbloquear sattle.me",
    cancel: "Cancelar"
  },
  profiles: {
    title: "Perfis",
    groups: {
      businesses: "Negócios",
      cards: "Cartões"
    },
    roles: {
      business: "O meu negócio",
      member: "Funcionário",
      card: "Cartão",
      cardOf: "Cartão · {{business}}",
      addCard: "Ainda sem cartão"
    },
    addCardLine: "Adicionar um cartão",
    organize: "Organizar",
    add: "Adicionar um perfil",
    addHint: "Convite ou novo cartão",
    openingCard: "A abrir o seu cartão…",
    chipLabel: "Perfis, {{name}}",
    current: "{{name}}, {{role}}, perfil mostrado",
    shown: "Perfil mostrado",
    change: "Mudar de perfil",
    changeLabel: "Mudar de perfil, {{name}}",
    hint: {
      title: "Os seus cartões estão aqui",
      label: "Os seus cartões estão aqui: passe de um para outro a partir da lista de perfis."
    },
    refused: {
      invoiceTitle: "Fatura pendente",
      invoiceBody: "Termine ou cancele a venda antes de mudar de perfil.",
      cardPaymentTitle: "Pagamento com cartão em curso",
      cardPaymentBody: "Aguarde o fim do pagamento antes de mudar de perfil.",
      frozenTitle: "Perfis indisponíveis",
      frozenBody: "Uma versão mais recente da app guardou-os: atualize a app.",
      failedTitle: "Não foi possível mudar de perfil",
      failedBody: "Tente novamente daqui a pouco."
    },
    addScreen: {
      title: "Adicionar um perfil",
      lead: "Os seus outros perfis ficam neste dispositivo: passe de um para outro a qualquer momento.",
      invitation: "Um convite",
      join: "Juntar-se por convite",
      account: "Uma conta sattle.me",
      logIn: "Iniciar sessão",
      boltCard: "Um BoltCard",
      addCard: "Adicionar um cartão",
      manageBoltCard: "Gerir o meu BoltCard",
      onPhone: "Com a app no telemóvel",
      create: "Criar a minha conta",
      oneAccount: "Uma só conta por dispositivo.",
      limitTitle: "{{count}} perfis no máximo",
      limitBody:
        "Este dispositivo já tem {{count}} perfis. Saia de um negócio para adicionar outro.",
      back: "Voltar",
      failedTitle: "Perfil não adicionado",
      failedBody: "Tente novamente daqui a pouco."
    },
    lockedCard: {
      title: "Cartão bloqueado",
      body: "Desbloqueie a app com a sua passkey para ver {{card}} e geri-lo."
    },
    memberships: {
      title: "Negócios onde sou funcionário",
      here: "Neste dispositivo",
      pending: "Ainda não neste dispositivo",
      elsewhere: "Noutro dispositivo",
      checking: "A verificar…",
      retry: "Tentar novamente",
      note: "Guardados com a sua conta: após terminar sessão ou num telemóvel novo, voltam assim que se liga, sem novo convite.",
      restoreFailedTitle: "{{business}} não recuperado",
      restoreFailedBody:
        "Os relays Nostr não responderam. Verifique a sua ligação à internet e tente novamente.",
      endedBody: "O negócio terminou este perfil de funcionário: será preciso um novo convite.",
      fullBody:
        "Este dispositivo já tem o número máximo de perfis. Saia de um negócio para recuperar outro."
    },
    signOut: {
      kept_one:
        "O seu perfil de funcionário em {{businesses}} também sai deste dispositivo: volta assim que se ligar de novo, sem novo convite.",
      kept_other:
        "Os seus perfis de funcionário em {{businesses}} também saem deste dispositivo: voltam assim que se ligar de novo, sem novo convite.",
      incomplete_one:
        "O seu perfil de funcionário em {{businesses}} não pôde ser guardado com a sua conta: será preciso um novo convite para o recuperar.",
      incomplete_other:
        "Os seus perfis de funcionário em {{businesses}} não puderam ser guardados com a sua conta: serão precisos novos convites para os recuperar."
    },
    notices: {
      removedTitle: "Removido de {{business}}",
      removedBody: "O negócio removeu-o da equipa: este perfil saiu deste dispositivo.",
      takenOverTitle: "{{business}} aberto noutro lado",
      takenOverBody: "Um perfil de funcionário só funciona num dispositivo de cada vez: saiu deste."
    }
  },
  navigation: {
    label: "Navegação",
    destinations: {
      pos: "Cobrar",
      wallet: "Carteira",
      stats: "Estatísticas",
      cards: "Cartões",
      articles: "Artigos",
      employees: "Funcionários",
      integrations: "Integrações",
      settings: "Definições"
    },
    memberWallet: "A minha atividade",
    card: "Cartão",
    groups: {
      sales: "Vendas",
      manage: "Gerir",
      account: "Conta"
    },
    more: "Mais",
    moreWith: "Mais, ecrã atual: {{name}}",
    moreWithWait: "{{more}} ({{name}})",
    close: "Fechar",
    customize: "Personalizar",
    customizeTitle: "Personalizar a barra",
    done: "Concluir",
    customizeHint: "Toque num destino para substituir <accent>{{name}}</accent>.",
    slotLabel: "{{name}}, posição {{index}}",
    swapLabel: "Colocar {{name}} na barra",
    currentLabel: "{{name}}, ecrã atual",
    pendingLabel: "{{name}}, fatura em curso",
    confirmingLabel: "{{name}}, pagamento em confirmação",
    lock: {
      tillMode: "Passar ao modo caixa",
      lockApp: "Bloquear a app",
      unlock: "Desbloquear com a sua passkey",
      lockedLabel: "{{name}}, bloqueado: desbloquear com a sua passkey",
      unlocking: "A desbloquear…",
      preparing: "A preparar o desbloqueio…",
      failedTitle: "Não foi possível desbloquear",
      otherAccount: "Esta passkey abre outra conta que não a deste dispositivo.",
      autoLockTitle: "Bloqueio em {{seconds}} s",
      autoLockBodyCard: "Sem atividade, a app bloqueia-se.",
      autoLockBody: "Sem atividade, a app volta ao modo caixa."
    },
    loadFailure: {
      title: "Ecrã não carregado",
      body: "Verifique a sua ligação à internet e recarregue a página.",
      reload: "Recarregar a página"
    },
    update: {
      title: "Nova versão disponível",
      body: "A atualização recarrega a página.",
      action: "Atualizar"
    }
  },
  team: {
    invite: "Convidar um funcionário",
    loading: "A carregar os seus funcionários…",
    guide: {
      title: "Cobre em equipa",
      lead: "Cada funcionário cobra com o seu próprio telemóvel, para o seu negócio.",
      invite: {
        title: "Convide",
        caption: "Escolha o nome: a app prepara o convite, um código QR e uma ligação."
      },
      activate: {
        title: "Ative o telemóvel dele",
        caption:
          "O funcionário lê o código QR ou abre a ligação: o telemóvel dele torna-se uma caixa do seu negócio."
      },
      sales: {
        title: "Acompanhe as vendas dele",
        caption: "Chegam à sua carteira, em nome dele; cada funcionário só vê as próprias vendas."
      }
    },
    noMatch: "Nenhum funcionário corresponde aos filtros.",
    offline: "Sem ligação: não foi possível verificar o estado dos convites.",
    rosterOffline:
      "Nenhum relé respondeu: não foi possível ler a lista de funcionários. Verifique a ligação e volte a este ecrã.",
    rosterPartial: "Nem todos os relés responderam: a lista de funcionários pode estar incompleta.",
    newer: "Alguns funcionários vêm de uma versão mais recente da app: atualize a app para os ver.",
    invitations: "Convites pendentes",
    employees: "Funcionários",
    columns: {
      name: "Nome",
      state: "Estado",
      date: "Data"
    },
    status: {
      invited: "Pendente",
      joined: "Ativo",
      left: "Saiu",
      expired: "Expirado"
    },
    detail: {
      invited: "Ligação criada a {{date}}",
      joined: "Juntou-se a {{date}}",
      left: "Saiu a {{date}}",
      expired: "Ligação expirada a {{date}}"
    },
    // Where an employee's device joined (its record's platform), beside its row's date.
    platform: {
      ios: "num iPhone ou iPad",
      android: "no Android",
      web: "num navegador web"
    },
    detailWithPlatform: "{{detail}}, {{platform}}",
    actions: {
      share: "Partilhar a ligação",
      showQr: "Mostrar a ligação e o código",
      renew: "Renovar o convite",
      deleteInvite: "Eliminar o convite",
      removeAccess: "Retirar o acesso",
      removeLeft: "Remover da lista"
    },
    inviteSheet: {
      title: "Convidar um funcionário",
      lead: "Com esta ligação, outro dispositivo recebe pagamentos para o seu negócio: o telemóvel de um funcionário ou uma caixa partilhada. Os pagamentos chegam diretamente à sua carteira.",
      can: "Este dispositivo poderá",
      canItems: {
        sell: "Cobrar: montante, artigos e leitura de códigos",
        methods: "Receber em Lightning, on-chain ou por cartão",
        links: "Enviar uma ligação de pagamento a um cliente",
        ownSales: "Ver as próprias vendas"
      },
      cannot: "Este dispositivo não poderá",
      cannotItems: {
        wallet: "Ver o seu saldo nem enviar fundos",
        settings: "Alterar os seus artigos, preços ou definições",
        otherSales: "Ver as vendas dos outros funcionários ou caixas",
        manage: "Gerir a equipa, os cartões ou as integrações"
      },
      revoke: "Pode retirar-lhe o acesso a qualquer momento.",
      nameLabel: "Nome",
      namePlaceholder: "Ex.: Alice ou Caixa 1",
      nameHint: "Aparece na sua carteira ao lado das vendas dele.",
      create: "Criar a ligação",
      notice:
        "A ligação será válida durante 48 horas e só funciona uma vez. Entregue-a apenas ao funcionário ou à caixa previstos: a primeira pessoa que a abrir pode ocupar esse lugar."
    },
    qrSheet: {
      title: "Convite para {{name}}",
      lead: "Leia este código com o dispositivo que vai receber pagamentos, ou envie a ligação para esse dispositivo.",
      leadDesktop:
        "Leia este código com o dispositivo que vai receber pagamentos para {{business}}, ou envie a ligação para esse dispositivo.",
      linkLabel: "Ligação de convite",
      copy: "Copiar a ligação",
      share: "Partilhar a ligação",
      copied: "Ligação copiada",
      copyFailed: "Não foi possível copiar a ligação. Selecione-a e copie-a.",
      done: "Concluir",
      notice:
        "Esta ligação só funciona uma vez e expira a {{date}}. Destina-se apenas a {{name}}: a primeira pessoa que a abrir pode ocupar esse lugar."
    },
    removeDialog: {
      title: "Remover {{name}}?",
      body: "{{name}} deixará de poder receber pagamentos para {{business}}. Os pagamentos anteriores ficam na carteira, em seu nome.",
      confirm: "Retirar o acesso",
      doneTitle: "Acesso retirado",
      doneBody: "{{name}} já não faz parte da equipa de {{business}}."
    },
    removeLeftDialog: {
      title: "Remover {{name}} da lista?",
      body: "{{name}} saiu de {{business}} a {{date}}. Os pagamentos anteriores ficam na carteira, em seu nome.",
      confirm: "Remover da lista",
      doneTitle: "Lista de funcionários atualizada",
      doneBody: "{{name}} deixa de aparecer nela."
    },
    deleteInviteDialog: {
      title: "Eliminar o convite de {{name}}?",
      body: "A ligação deixará de funcionar: {{name}} não poderá juntar-se a {{business}} com ela.",
      confirm: "Eliminar o convite",
      doneTitle: "Ligação de convite desativada",
      doneBody: "{{name}} já não poderá juntar-se a {{business}}."
    },
    cancelSalesDialog: {
      unknownLead: "Não foi possível verificar o estado das faturas de {{name}}.",
      linksLeft:
        "{{name}} já não faz parte da equipa de {{business}}. As ligações de pagamento que não foi possível cancelar continuam a poder ser pagas até ao seu fim: os pagamentos chegam à carteira.",
      title: "Anular as faturas de {{name}}?",
      lead: "Algumas faturas de {{name}} ainda não são definitivas.",
      links:
        "As suas ligações de pagamento que ainda não receberam nada serão anuladas: a sua página deixará de mostrar um código para pagar. As que foram pagas serão finalizadas.",
      invoices:
        "As faturas mostradas no seu dispositivo serão anuladas: o dispositivo deixa de as mostrar assim que recebe a retirada do seu acesso.",
      end: "Um cliente que já digitalizou ou copiou uma fatura ainda pode pagá-la: o pagamento chega à carteira. Depois, o acesso de {{name}} é retirado.",
      confirm: "Anular e retirar",
      progress: "A anular as faturas de {{name}}…"
    },
    failedTitle: "Ação impossível",
    unreachableTitle: "Sem ligação",
    errors: {
      noAccount: "Desbloqueie este ponto de venda com a sua passkey para gerir a equipa.",
      noWebApp: "Os convites ainda não estão disponíveis nesta versão da app.",
      tooMany: "A sua equipa já tem 100 funcionários.",
      invalidName: "Introduza o nome do funcionário.",
      unreachable:
        "Não foi possível publicar o convite. Verifique a sua ligação à internet e tente novamente.",
      unpublished:
        "O funcionário foi adicionado à lista, mas não foi possível publicar o seu convite. Partilhe a sua ligação a partir da lista para tentar novamente.",
      removeUnreachable:
        "Não foi possível publicar a remoção. Verifique a sua ligação à internet e tente novamente.",
      removeFailed: "Não foi possível guardar a remoção. Tente novamente.",
      removalUnsaved:
        "O acesso deste funcionário foi cortado, mas não foi possível guardar a remoção. Tente novamente: também será guardada da próxima vez que abrir a sua conta.",
      salesInProgress:
        "Algumas faturas deste funcionário ainda não são definitivas. Tente novamente quando a sua versão final for publicada (até 3 horas após o fim de uma fatura não paga).",
      integrationPending:
        "Uma integração tem pagamentos ainda não definitivos. Tente novamente quando o forem.",
      exportNewer:
        "Uma versão mais recente da app alterou este assistente. Atualize a app para o alterar",
      invoicesNewer:
        "Uma versão mais recente da app alterou este assistente. Atualize a app para o alterar"
    },
    removedNotice: "Este dispositivo já não faz parte da equipa de {{business}}.",
    join: {
      title: "Juntar-se a uma equipa",
      scanLead: "Leia o código QR de convite que o proprietário do negócio lhe mostra.",
      cameraAppLead: "Leia o código QR de convite com a câmara do telemóvel: abre esta página.",
      cameraNeeded: "A câmara serve para ler o código QR de convite.",
      allowCamera: "Permitir a câmara",
      openSettings: "Abrir as definições",
      pasteLabel: "Ou cole a ligação de convite",
      checking: "A ler o convite…",
      joining: "A juntar-se à equipa…",
      as: "Vai receber pagamentos para {{business}} como {{name}}.",
      rights:
        "Este dispositivo vai criar faturas pagas a {{business}}. Não terá acesso à carteira, às definições nem às vendas dos outros funcionários.",
      confirm: "Juntar-se à equipa",
      scanAnother: "Ler outro convite",
      errors: {
        invalid: "Esta não é uma ligação de convite. Verifique se foi copiada na totalidade.",
        notFound: "Este convite não existe ou expirou. Peça um novo ao proprietário.",
        closed: "Este convite já foi utilizado. Peça um novo ao proprietário.",
        expired: "Este convite expirou. Peça um novo ao proprietário.",
        newer:
          "Este convite vem de uma versão mais recente da app. Atualize a app e tente novamente.",
        unreachable: "Sem ligação. Verifique a sua ligação à internet e tente novamente.",
        removed: "O proprietário retirou este convite.",
        alreadySetUp:
          "Este dispositivo já tem um perfil de funcionário para este negócio: mude para ele a partir da lista de perfis."
      }
    }
  },
  integrations: {
    create: "Criar uma integração",
    loading: "A carregar as suas integrações…",
    guide: {
      title: "Cobre na sua loja online",
      lead: "Uma integração permite a uma loja online ou a uma ferramenta cobrar aos seus clientes na sua conta.",
      create: {
        title: "Crie a integração",
        caption: "Escolha a sua loja (WooCommerce, PrestaShop…) ou a linguagem do seu servidor."
      },
      key: {
        title: "Entregue a chave secreta",
        caption:
          "Cole-a na sua loja ou confie-a ao seu programador. Fica no servidor, nunca com os seus clientes."
      },
      pay: {
        title: "Os seus clientes pagam",
        caption: "Em cada encomenda, a loja mostra a fatura. O pagamento chega à sua carteira."
      }
    },
    noMatch: "Nenhuma integração corresponde aos filtros.",
    offline:
      "Nenhum relé respondeu: não foi possível ler a lista de integrações. Verifique a ligação e volte a este ecrã.",
    partial: "Nem todos os relés responderam: a lista de integrações pode estar incompleta.",
    newer: "Algumas integrações vêm de uma versão mais recente da app: atualize a app para as ver.",
    columns: {
      name: "Nome",
      date: "Criada a"
    },
    created: "Criada a {{date}}",
    addresses: {
      available: "Endereços onchain disponíveis",
      title: "Endereços onchain",
      filling: "Endereços onchain · a preencher…",
      stale: "Endereços onchain · desatualizado",
      fillingShort: "A preencher…",
      staleShort: "Desatualizado",
      reading: "A ler…",
      unread: "Não lido",
      newer: "Atualize a app",
      lightningOnly: "As novas encomendas só podem ser pagas por Lightning.",
      label: {
        available_one: "{{count}} endereço onchain disponível em {{total}}",
        available_other: "{{count}} endereços onchain disponíveis em {{total}}",
        stale_one: "{{count}} endereço onchain em {{total}} na última leitura, desatualizado",
        stale_other: "{{count}} endereços onchain em {{total}} na última leitura, desatualizado",
        reading: "A ler os endereços onchain",
        unread: "Endereços onchain: número não lido",
        newer: "Endereços onchain: atualize a app"
      },
      detail: {
        lead: "Cada encomenda de {{min}} sats ou mais reserva um endereço onchain durante a sua fatura, para poder ser paga na blockchain Bitcoin. Sem um endereço disponível, só pode ser paga por Lightning.",
        available: "Disponíveis",
        inUse: "Usados por encomendas em curso",
        toRenew: "A substituir",
        normal: "Os seus clientes podem pagar onchain e por Lightning.",
        busyTitle: "Há muitas encomendas em curso",
        busy: "Os seus endereços ficam livres alguns minutos após o fim de cada fatura.",
        emptyTitle: "Nenhum endereço onchain disponível",
        freed: "Os endereços ficam livres alguns minutos após o fim de cada fatura.",
        fillingTitle: "A app está a preparar novos endereços",
        filling: "Mantenha-a aberta e ligada à internet.",
        unread: "Os relés não responderam: não foi possível ler o número de endereços.",
        stale: "Última leitura há alguns instantes: a ligação foi interrompida.",
        newer: "Estes endereços são geridos por uma versão mais recente da app: atualize a app."
      }
    },
    actions: {
      remove: "Retirar a integração"
    },
    createSheet: {
      title: "Nova integração",
      lead: "O que pretende fazer?",
      shops: "Lojas online",
      shopsDoor: "Receber na minha loja online",
      shopsDoorDetail: "Um plugin, guiado passo a passo",
      moreLogos: "+{{count}}",
      developers: "Para programadores",
      developersDetail_one: "SDK: {{names}} e mais {{count}}",
      developersDetail_other: "SDK: {{names}} e mais {{count}}",
      soon: "Em breve",
      soonLabel: "{{name}}: em breve",
      source: "Código-fonte",
      sourceLabel: "{{name}}: código-fonte no GitHub",
      oneShopTitle: "Uma chave para uma só loja",
      oneShop:
        "Os servidores de uma mesma loja partilham a sua chave; duas lojas, nunca: as suas encomendas misturar-se-iam, e uma poderia passar por paga com o pagamento da outra. Para outra loja, crie outra integração.",
      namePlaceholder: "Loja online"
    },
    agent: {
      row: "Adicionar pagamentos em bitcoin à minha app ou serviço",
      rowDetail: "Um prompt pronto a copiar para o seu agente de IA",
      badge: "Novo",
      title: "App ou serviço",
      lead: "Dê este prompt ao seu agente de IA (Claude Code, Cursor, Codex…): ele adiciona os pagamentos em bitcoin à sua app ou serviço.",
      promptStep: {
        title: "Copiar o prompt",
        copy: "Copiar o prompt",
        copied: "Prompt copiado",
        copyFailed: "Não foi possível copiar o prompt",
        showAll: "Mostrar o prompt completo",
        showLess: "Mostrar menos"
      },
      keyStep: {
        title: "Criar a chave secreta",
        lead: "O seu agente de IA dir-lhe-á onde a colocar. Só será mostrada uma vez.",
        namePlaceholder: "A minha app"
      },
      keySheet: {
        paste:
          "Coloque-a onde o seu agente de IA lhe indicar, mas nunca a cole na conversa com ele."
      },
      prompt: [
        "Adiciona pagamentos em bitcoin (Lightning e on-chain) a este projeto com sattle.me.",
        "",
        "Como funciona",
        "- A sattle.me não tem API nem servidor para as integrações: tudo acontece no servidor deste projeto, com o SDK oficial «sattle.me checkout». Os pagamentos chegam diretamente à minha carteira sattle.me.",
        "- O SDK só precisa da chave secreta da minha integração (sattleme_ck_…), que eu próprio crio na app sattle.me.",
        "",
        "O que te peço",
        "1. Identifica a linguagem do servidor deste projeto e instala o SDK correspondente:",
        "{{sdks}}",
        "   Antes de escrever código, lê o README do SDK e segue-o: é ele a referência.",
        "2. Lê a chave da variável de ambiente {{envVar}}, apenas no servidor. Nunca a escrevas no código, num repositório, num registo, numa página web ou numa app móvel. Não me peças para a colar nesta conversa: diz-me onde a definir (ficheiro .env ignorado pelo git, segredos do alojamento).",
        "3. Quando um cliente paga, cria a fatura da sua encomenda no servidor: uma referência única por encomenda, gerada pelo servidor, e um montante exato (em sats ou numa moeda), escrito como uma cadeia de dígitos, nunca como um número de vírgula flutuante. Guarda a fatura com a encomenda: uma encomenda só tem uma fatura de cada vez.",
        "4. Mostra a fatura ao cliente: o código QR do seu «paymentUri», uma ligação «Abrir na carteira» e o tempo restante. Ou envia-o para a página de pagamento alojada pela sattle.me («checkout link»), se estiver disponível.",
        "5. Verifica o pagamento no servidor, a partir da fatura guardada com a encomenda, nunca de uma fatura enviada pelo navegador. Não há webhook: é o servidor que consulta o estado. Marca a encomenda como paga apenas quando o estado for «paid»; trata também «unconfirmed» (pagamento on-chain visto, ainda não confirmado) e «expired» (a encomenda pode receber uma nova fatura).",
        "6. Escreve os testes do que adicionares. Não há rede de testes: explica-me como experimentar com um pequeno montante real.",
        "",
        "Se este projeto não tiver servidor, ou se nenhum SDK corresponder à sua linguagem, para e propõe-me uma solução (por exemplo, um pequeno serviço à parte, numa destas linguagens): a chave nunca deve acabar num navegador ou numa app móvel. O protocolo está descrito aqui: {{spec}}",
        "",
        "Começa por me fazer as perguntas úteis (onde se paga neste projeto, em que moeda estão os preços, o que fazer depois de a encomenda ser paga) e depois propõe-me um plano antes de programar."
      ].join("\n")
    },
    sdk: {
      lead: "O SDK {{name}} cria no seu servidor a fatura de cada encomenda e verifica o seu pagamento.",
      package: "O pacote",
      open: "Abrir em {{site}}",
      openLabel: "Abrir {{name}} em {{site}}",
      readme: "O seu README explica como instalá-lo e usá-lo.",
      key: "A chave secreta"
    },
    files: {
      show: "Mostrar os passos de {{name}}",
      copyName: "Copiar o nome {{name}}",
      nameCopied: "Nome copiado: {{name}}",
      copy: "Copiar o conteúdo",
      copied: "Conteúdo copiado",
      contentCopied: "Conteúdo de {{name}} copiado",
      copyFailed: "Não foi possível copiar. Tente novamente.",
      readFailed: "A app não conseguiu ler este ficheiro: feche o guia e abra-o novamente.",
      lastLine: "Depois de colado, termina na linha {{line}}.",
      pasted: "Colado",
      progress: "Colados: {{count}} de {{total}}"
    },
    keyStep: {
      title: "Criar a chave desta loja",
      leadShop:
        "Faça-o quando o campo da chave estiver aberto em {{platform}}: só será mostrada uma vez.",
      leadSdk:
        "O seu servidor lê-a de uma variável de ambiente, nunca de uma página web nem de um repositório de código. Só será mostrada uma vez.",
      shopName: "Nome da loja",
      siteName: "Nome do site ou da ferramenta",
      nameHint: "Aparece na sua carteira ao lado das vendas dela.",
      create: "Criar a chave"
    },
    guides: {
      wix: {
        editor: {
          title: "Abrir o código do site",
          body: "Num computador, abra o editor do seu site Wix. No topo, clique em «Dev Mode» e depois em «Turn on Dev Mode»: à esquerda do editor aparece uma coluna de ícones. Este guia mostra o Editor Wix; no Wix Studio os ecrãs são diferentes. Os nomes do Wix aqui são os ingleses.",
          image: "O menu «Dev Mode» do Editor Wix e o seu botão «Turn on Dev Mode», enquadrados."
        },
        packages: {
          title: "Abrir os pacotes",
          body: "Nessa coluna de ícones, clique no cubo («Packages & Apps»). Em «npm», clique em «+ Install packages from npm».",
          image:
            "O painel «Packages & Apps» do Wix: o ícone do cubo e a ligação «+ Install packages from npm», enquadrados."
        },
        install: {
          title: "Instalar dois pacotes do Wix",
          body: "Abre-se uma janela «Package Manager». Na sua pesquisa, escreva @wix/ecom e clique em «Install» na linha @wix/ecom (e não noutra de nome parecido). Espere que termine e faça o mesmo com @wix/essentials. Feche a janela: os dois pacotes aparecem em «npm». São duas ferramentas do Wix de que o plugin precisa.",
          image:
            "A janela «Package Manager»: @wix/ecom escrito na sua pesquisa e o botão «Install» da linha @wix/ecom, enquadrados."
        },
        files: {
          title: "Criar os 6 ficheiros",
          body: "Em «Backend & Public» (o ícone { } da coluna), crie cada ficheiro no seu lugar, por esta ordem, e cole o seu conteúdo, copiado daqui: o do plugin {{version}}, verificado pela app.",
          where: {
            js: "Backend › + › Add .js file",
            file: "Backend › + › Add file",
            servicePlugin: "Service Plugins › + › Payment",
            servicePluginConfig: "Service Plugins › payment-provider › sattlemeCheckout"
          },
          how: {
            js: "Chame-lhe {{name}} e cole o seu conteúdo. É o maior: espere que o Wix o mostre todo antes de clicar noutro sítio.",
            file: "Chame-lhe {{name}}. O Wix põe lá um exemplo: selecione tudo (Ctrl+A, ou ⌘A num Mac) e cole.",
            servicePlugin:
              "Chame ao plugin sattlemeCheckout e depois «Add & Edit Code»: o Wix cria este ficheiro e o seguinte. Verifique que o separador aberto é {{name}}, selecione tudo e cole.",
            servicePluginConfig:
              "O Wix criou-o com sattlemeCheckout.js: abra-o, selecione tudo e cole."
          },
          sharedCode:
            "O seu site já tem o seu próprio {{name}}? Não o substitua: cole o conteúdo copiado no fim do seu, por baixo das suas linhas.",
          sharedJobs:
            "O seu site já tem o seu próprio {{name}}? Não o substitua: acrescente a tarefa do plugin (o bloco entre chavetas da sua lista «jobs») à lista «jobs» do seu, separada por uma vírgula.",
          image:
            "O painel «Backend & Public» do Wix: o + de «Backend» e as opções «Add .js file» e «Add file» do seu menu, enquadrados."
        },
        secrets: {
          title: "Abrir o Secrets Manager",
          body: "No painel do site, «Developer Tools» › «Secrets Manager». Guarde um segredo chamado sattleme-checkout-status-token, com um valor aleatório de 32 caracteres ou mais (do seu gestor de palavras-passe): a palavra-passe da página de estado do plugin. Depois «+ Add Secret» outra vez, chamado sattleme-checkout-key.",
          image:
            "O Secrets Manager do Wix: «Secrets Manager» em «Developer Tools» e a ligação «+ Add Secret», enquadrados."
        },
        save: {
          title: "Guardar a chave",
          body: "Cole a chave como valor do segredo sattleme-checkout-key e guarde. Fica nesse segredo: não a escreva em mais nenhum lugar do Wix.",
          image:
            "A janela «Add secret» do Wix, chamada sattleme-checkout-key: o seu campo «Value» vazio e o seu botão «Add Secret», enquadrados."
        },
        publish: {
          title: "Publicar uma vez",
          body: "No editor, clique uma única vez em «Publish»: cada clique faz uma publicação.",
          image: "O topo do Editor Wix: o botão «Publish», enquadrado."
        },
        status: {
          title: "Abrir a página de estado",
          body: "Abra o endereço do seu site seguido de /_functions/sattlemeCheckoutStatus e introduza o token (o valor do segredo sattleme-checkout-status-token). A página mostra o plugin {{version}}. Faça-o antes de ligar: ela guarda o endereço do site, onde os seus clientes pagam.",
          image: "A página de estado do plugin: o seu campo do token e o seu botão, enquadrados."
        },
        connect: {
          title: "Ligar o pagamento",
          body: "No painel, «Settings» › «Accept Payments» › «Bitcoin (Lightning / on-chain)» › «Connect». Primeiro campo: sattleme-checkout-key, o nome do segredo, nunca a própria chave. Segundo campo: 15, os minutos para pagar uma fatura (de 1 a 60). Depois «Connect».",
          image:
            "O formulário de ligação do Wix: sattleme-checkout-key no primeiro campo, 15 no segundo e o botão «Connect», enquadrados."
        },
        check: {
          title: "Testar um pagamento",
          body: "Faça uma encomenda no seu site, primeiro num site de teste, e escolha «Bitcoin (Lightning / on-chain)»: abre-se a página de pagamento do plugin.",
          image:
            "A página de pagamento do plugin: «Pay with Bitcoin», o montante em sats e o tempo que falta para pagar."
        }
      },
      bebop: {
        open: {
          title: "Abrir as definições do sattle.me",
          body: "Na administração do be-BOP, abra «Pagamentos» → «sattle.me». Se não estiver na lista, atualize primeiro o be-BOP.",
          image:
            "Captura de ecrã do be-BOP: o menu da administração, «sattle.me» enquadrado sob «Payment Settings»"
        },
        save: {
          title: "Colar a chave e guardar",
          body: "Cole a chave em «Chave de integração (app sattle.me > Integrações)». Para aceitar também pagamentos onchain, marque «Aceitar também pagamentos on-chain (método Bitcoin)». Depois, clique em «Guardar».",
          image:
            "Captura de ecrã do be-BOP: as definições do sattle.me, o campo «Integration key», a caixa «Also take on-chain payments» e o botão «Save» enquadrados"
        },
        test: {
          title: "Testar a ligação",
          body: "Clique em «Testar a ligação»: o be-BOP lê a integração com a sua chave, sem fazer nenhuma fatura, e mostra «Ligação bem-sucedida. As credenciais sattle.me funcionam.». Se os pagamentos onchain estiverem marcados, verifica também que a integração tem endereços Bitcoin: esta app dá-lhos quando é criada e, depois, a cada desbloqueio com a sua passkey, com ligação à internet. Se o teste falhar, verifique a chave, desbloqueie esta app e teste de novo.",
          image:
            "Captura de ecrã do be-BOP: as definições do sattle.me, o botão «Test connection» enquadrado"
        },
        prefer: {
          title: "Pôr o sattle.me em primeiro lugar",
          body: "Se outro processador já aceita pagamentos Lightning ou onchain na sua loja, abra «Definições» → «Geral». Em «Preferências do processador de pagamento», escolha «sattleme» como «Processador Lightning preferido» e «sattleme-onchain» como «Processador Bitcoin on-chain preferido» e, depois, clique em «Atualizar» no fundo da página.",
          image:
            "Captura de ecrã do be-BOP: «Payment processor preferences», sattleme-onchain e sattleme escolhidos e enquadrados"
        },
        check: {
          title: "Verificar a sua loja",
          body: "No passo do pagamento, os seus clientes já podem escolher «Lightning» como «Método de pagamento», e também «Onchain» se marcou os pagamentos onchain: o be-BOP propõe-no a partir de 10 000 sats. Depois de feita a encomenda, pagam-na lendo um código QR. Um pagamento onchain paga a encomenda após 3 confirmações, cerca de 30 minutos, mais com comissões baixas. Cada pagamento é um pagamento real em bitcoin, para a sua carteira.",
          image:
            "Captura de ecrã de uma loja be-BOP: «Lightning» como «Payment method» no passo do pagamento"
        }
      },
      pretix: {
        plugins: {
          title: "Abrir os plugins do evento",
          body: "No backend do pretix, abra o seu evento e, depois, no menu dele, «Configurações» → «Plugins».",
          image: "Captura de ecrã do pretix: o menu do evento, «Plugins» destacado sob «Settings»"
        },
        enable: {
          title: "Ativar o plugin",
          body: "Procure «sattle.me» e clique em «Ativar».",
          image:
            "Captura de ecrã do pretix: os plugins, filtrados por «sattle.me», o botão «Enable» destacado"
        },
        open: {
          title: "Abrir as definições do plugin",
          body: "Em «Configurações» → «Pagamento», clique em «Configurações» ao lado de «Bitcoin (sattle.me)».",
          image:
            "Captura de ecrã do pretix: os meios de pagamento, o botão «Settings» de «Bitcoin (sattle.me)» destacado"
        },
        save: {
          title: "Colar a chave e guardar",
          body: "Marque «Habilitar método de pagamento», cole a chave em «Integration key» e clique em «Salve» no fundo da página: o pretix verifica-a e, depois, nunca mais a mostra. «Time to pay» é o tempo que o cliente tem para pagar uma fatura: de 1 a 60 minutos, 15 por predefinição.",
          image:
            "Captura de ecrã do pretix: as definições de Bitcoin (sattle.me), a caixa «Enable payment method» e o campo «Integration key» destacados"
        },
        channels: {
          title: "Escolher os canais de venda",
          body: "Na mesma página, «Restringir a canais de vendas específicos» indica onde os seus clientes podem pagar em bitcoin: «Loja online» por predefinição. Marque os outros canais que quiser e clique em «Salve».",
          image:
            "Captura de ecrã do pretix: «Restrict to specific sales channels», a caixa «Online shop» destacada"
        },
        check: {
          title: "Verificar a sua loja",
          body: "No passo do pagamento, os seus clientes já podem escolher «Bitcoin» e ler um código QR: em Lightning abaixo de cerca de 1000 sats, em Lightning ou onchain acima. Um pagamento onchain aparece em confirmação em menos de um minuto e paga a encomenda após 3 confirmações, cerca de 30 minutos, mais com comissões baixas. Quando o mempool.space demora a responder, uma fatura pode ser criada só em Lightning. Mesmo no modo de teste do pretix, cada pagamento é um pagamento real em bitcoin, para a sua carteira.",
          image: "Captura de ecrã de uma loja pretix: «Bitcoin» no passo do pagamento"
        }
      },
      accessingapp: {
        open: {
          title: "Abrir os prestadores de pagamento",
          body: "No backoffice do accessing.app, abra o seu ponto de venda e, no menu (☰), «Prestadores de serviços de pagamento».",
          image:
            "Captura de ecrã do accessing.app: o menu do ponto de venda, «Payment service providers» enquadrado"
        },
        provider: {
          title: "Abrir o Sattle.me",
          body: "Clique em «Sattle.me». Se não estiver na lista, o seu accessing.app ainda não o disponibiliza.",
          image:
            "Captura de ecrã do accessing.app: os prestadores de serviços de pagamento, «Sattle.me» enquadrado"
        },
        save: {
          title: "Colar a chave e guardar",
          body: "Ative «Fornecedor ativo», cole a chave em «Chave API» e, depois, clique em «Registe-se».",
          image:
            "Captura de ecrã do accessing.app: as definições do Sattle.me, o interruptor «Active provider», o campo «API key» e o botão «Register» enquadrados"
        },
        check: {
          title: "Verificar a configuração",
          body: "Depois de guardar a chave, clique em «Verificar a configuração» (abra novamente «Sattle.me» se a janela se fechou): aparece um ✓ quando a configuração funciona. Caso contrário, verifique a chave, guarde-a de novo e verifique outra vez.",
          image:
            "Captura de ecrã do accessing.app: as definições do Sattle.me, «Check configuration» enquadrado com o seu ✓"
        },
        checkout: {
          title: "Verificar a sua loja",
          body: "No passo do pagamento, os seus clientes podem agora escolher «Sattle.me» e, depois, clicar em «Pagar a encomenda».",
          image:
            "Captura de ecrã de uma loja accessing.app: «Sattle.me» escolhido no passo do pagamento"
        }
      },
      nopcommerce: {
        download: {
          title: "Transferir o plugin",
          body: "Transfira o plugin: um arquivo .zip, a manter tal como está, sem o descomprimir. Requer o nopCommerce 5.00.",
          link: "Abrir o marketplace do nopCommerce",
          file: "Transferir a versão {{version}}"
        },
        plugins: {
          title: "Abrir os plugins locais",
          body: "Na administração do nopCommerce, abra «Configuration» → «Local plugins».",
          image:
            "Captura de ecrã do nopCommerce: o menu da administração, «Local plugins» destacado"
        },
        upload: {
          title: "Carregar o arquivo",
          body: "Clique em «Upload plugin or theme», escolha o arquivo e, depois, clique em «Upload plugin or theme» na janela que se abre.",
          image:
            "Captura de ecrã do nopCommerce: a janela «Upload plugin or theme», o arquivo escolhido, o botão «Upload plugin or theme» destacado"
        },
        restart: {
          title: "Reiniciar o nopCommerce",
          body: "Clique em «Restart application to apply changes» no topo da página e espere que a página volte a aparecer: a sua loja não responde enquanto o nopCommerce reinicia. O plugin só aparece na lista depois deste reinício.",
          image:
            "Captura de ecrã do nopCommerce: «Local plugins», o botão «Restart application to apply changes» destacado"
        },
        install: {
          title: "Instalar o plugin",
          body: "Na lista, encontre «Bitcoin (sattle.me)», no grupo «Payment methods», clique em «Install» e, depois, de novo em «Restart application to apply changes».",
          image:
            "Captura de ecrã do nopCommerce: o plugin Bitcoin (sattle.me) na lista, o botão «Install» destacado"
        },
        open: {
          title: "Abrir as definições",
          body: "Depois de o nopCommerce reiniciar, clique em «Configure» sob «Bitcoin (sattle.me)». Também o encontra em «Configuration» → «Payment methods».",
          image:
            "Captura de ecrã do nopCommerce: o plugin Bitcoin (sattle.me), instalado, o botão «Configure» destacado"
        },
        save: {
          title: "Colar a chave e guardar",
          body: "Marque «Enabled», cole a chave em «Integration key» e clique em «Save» no fundo da página: o plugin verifica-a e, depois, nunca mais a mostra. «Time to pay (minutes)» é o tempo que o cliente tem para pagar uma fatura: de 1 a 60 minutos, 15 por predefinição.",
          image:
            "Captura de ecrã do nopCommerce: as definições de Bitcoin (sattle.me), a caixa «Enabled» e o campo «Integration key» destacados"
        },
        check: {
          title: "Verificar a sua loja",
          body: "No passo do pagamento, os seus clientes já podem escolher «Bitcoin». Depois de confirmada a encomenda, pagam-na numa página da sua loja lendo um código QR: em Lightning abaixo de cerca de 1000 sats, em Lightning ou onchain acima. Um pagamento onchain paga a encomenda após 3 confirmações, cerca de 30 minutos, mais com comissões baixas. Os pagamentos também são verificados pelas tarefas agendadas do nopCommerce, que têm de conseguir chegar ao URL da sua loja. Cada pagamento é um pagamento real em bitcoin, para a sua carteira.",
          image: "Captura de ecrã de uma loja nopCommerce: «Bitcoin» no passo do pagamento"
        },
        autoCancel: {
          title: "Excluir Bitcoin do cancelamento automático",
          body: "Se «Enable auto-canceling of unpaid orders» estiver marcada («Configuration» → «Settings» → «Order settings»), adicione «Bitcoin (sattle.me)» aos seus «Excluded payment methods», para que uma encomenda cujo pagamento está em confirmação não seja cancelada."
        }
      },
      woocommerce: {
        download: {
          title: "Transferir o plugin",
          body: "Transfira o ficheiro do plugin, sattleme-for-woocommerce-….zip, e mantenha-o tal como está, sem o descomprimir. O plugin requer o WordPress 7.0, o WooCommerce 11.1 e o PHP 8.2, ou mais recentes.",
          link: "Abrir a página GitHub do plugin",
          file: "Transferir a versão {{version}}"
        },
        upload: {
          title: "Carregar o ficheiro",
          body: "Na administração do WordPress, abra «Plugins» → «Adicionar plugin», clique em «Carregar plugin» no topo da página, escolha o ficheiro e clique em «Instalar agora».",
          image:
            "Captura de ecrã do WordPress: «Upload Plugin» e o ficheiro escolhido, os botões «Upload Plugin» e «Install Now» destacados"
        },
        activate: {
          title: "Activar o plugin",
          body: "Depois de o plugin estar instalado, clique em «Activar plugin».",
          image:
            "Captura de ecrã do WordPress: o plugin instalado, o botão «Activate Plugin» destacado"
        },
        open: {
          title: "Abrir as suas definições",
          body: "Em «Plugins», sob «sattle.me for WooCommerce», clique em «Settings». Também lá chega por «WooCommerce» → «Configurações» → «Pagamentos», com o nome «sattle.me (Bitcoin)».",
          image:
            "Captura de ecrã do WordPress: o plugin sattle.me for WooCommerce na lista de plugins, a ligação «Settings» destacada"
        },
        save: {
          title: "Colar a chave e guardar",
          body: "Marque «Accept Bitcoin payments with sattle.me», cole a chave em «Integration key» e clique em «Guardar alterações» no fundo da página: o plugin verifica a chave e nunca mais a mostra. A página indica então «Connected to», seguido do nome da sua empresa. «Time to pay» é o tempo que o cliente tem para pagar uma fatura: de 1 a 60 minutos, 15 por predefinição.",
          image:
            "Captura de ecrã do WordPress: as definições de sattle.me (Bitcoin) guardadas, «Connected to» e a caixa marcada destacados"
        },
        check: {
          title: "Verificar a sua loja",
          body: "No passo do pagamento, os seus clientes já podem pagar em bitcoin, com o logótipo da sattle.me. Depois de feita a encomenda, pagam-na numa página da sua loja ao ler um código QR: em Lightning abaixo de cerca de 1000 sats, em Lightning ou onchain acima. Um pagamento onchain paga a encomenda após 3 confirmações, cerca de 30 minutos, mais com comissões baixas. O plugin também verifica os pagamentos a cada minuto, mesmo com a página de pagamento fechada, através das tarefas agendadas do WordPress (WP-Cron): numa loja com poucas visitas, faça com que o cron do seu servidor as execute a cada minuto, como explica o README do plugin. Cada pagamento é um pagamento real em bitcoin, para a sua carteira.",
          image:
            "Captura de ecrã de uma loja WooCommerce: o pagamento em bitcoin no passo do pagamento"
        }
      },
      grandnode: {
        download: {
          title: "Transferir o plugin",
          body: "Transfira o arquivo do plugin, Payments.Sattleme-….zip, e mantenha-o tal como está, sem o descomprimir. Requer o GrandNode 2.4.",
          link: "Abrir a página GitHub do plugin",
          file: "Transferir a versão {{version}}"
        },
        plugins: {
          title: "Abrir os plugins locais",
          body: "Na administração do GrandNode, abra «Plugins» → «Local plugins».",
          image:
            "Captura de ecrã do GrandNode: o menu «Plugins» da administração, «Local plugins» destacado"
        },
        upload: {
          title: "Carregar o arquivo",
          body: "Clique em «Upload» no topo da página, escolha o arquivo e, depois, clique em «Upload» na janela que se abre. O GrandNode mostra «Plugin uploaded» e, depois, desliga-se para reiniciar: recarregue a página no navegador (não com «Reload list of plugins», que volta a parar o GrandNode) até a lista de plugins voltar a aparecer; a sua loja não responde entretanto. Se continuar sem responder ao fim de alguns minutos, reinicie o GrandNode (o seu serviço ou o seu contentor).",
          image:
            "Captura de ecrã do GrandNode: a janela «Upload», o arquivo escolhido, o seu botão «Upload» destacado"
        },
        install: {
          title: "Instalar o plugin",
          body: "Na lista, encontre «Bitcoin (sattle.me)», no grupo «Payment methods»: a sua etiqueta «Installed» fica a vermelho enquanto não estiver instalado. Clique em «Install»: o GrandNode reinicia de novo. Recarregue a página da mesma forma.",
          image:
            "Captura de ecrã do GrandNode: o plugin Bitcoin (sattle.me) na lista, o seu botão «Install» destacado"
        },
        open: {
          title: "Abrir as definições",
          body: "Quando «Configure» aparecer junto a «Bitcoin (sattle.me)», clique nele. Também encontra as definições em «Configuration» → «Payment» → «Payment methods», com o nome «Bitcoin».",
          image:
            "Captura de ecrã do GrandNode: o plugin Bitcoin (sattle.me), instalado, o seu botão «Configure» destacado"
        },
        save: {
          title: "Colar a chave e guardar",
          body: "Ative «Enabled», cole a chave em «Integration key» e clique em «Save» no topo da página: o plugin verifica-a e, depois, nunca mais a mostra. «Time to pay (minutes)» é o tempo que o cliente tem para pagar uma fatura: de 1 a 60 minutos, 15 por predefinição.",
          image:
            "Captura de ecrã do GrandNode: as definições de Bitcoin (sattle.me), «Enabled», o campo «Integration key» e «Save» destacados"
        },
        check: {
          title: "Verificar a sua loja",
          body: "No passo do pagamento, os seus clientes já podem pagar em bitcoin, com o logótipo da sattle.me. Depois de confirmada a encomenda, pagam-na numa página da sua loja lendo um código QR: em Lightning abaixo de cerca de 1000 sats, em Lightning ou onchain acima. Um pagamento onchain paga a encomenda após 3 confirmações, cerca de 30 minutos, mais com comissões baixas. O GrandNode também verifica os pagamentos a cada minuto, mesmo com a página de pagamento fechada. Cada pagamento é um pagamento real em bitcoin, para a sua carteira.",
          image:
            "Captura de ecrã de uma loja GrandNode: o pagamento em bitcoin no passo do pagamento"
        }
      },
      smartstore: {
        download: {
          title: "Transferir o plugin",
          body: "Transfira o pacote do plugin, Smartstore.Module.Sattleme.Bitcoin.….zip, e mantenha-o tal como está, sem o descomprimir. O plugin requer o Smartstore 6.4.",
          link: "Abrir a página GitHub do plugin",
          file: "Transferir a versão {{version}}"
        },
        plugins: {
          title: "Abrir os plugins",
          body: "Na administração do Smartstore, abra «Plugins» → «Manage plugins».",
          image:
            "Captura de ecrã do Smartstore: o menu «Plugins» da administração, «Manage plugins» enquadrado"
        },
        upload: {
          title: "Carregar o pacote",
          body: "Clique em «Upload plugin» no topo da página e escolha o pacote: o Smartstore carrega-o de imediato e confirma que está carregado e descomprimido.",
          image:
            "Captura de ecrã do Smartstore: a página dos plugins, o seu botão «Upload plugin» enquadrado"
        },
        reload: {
          title: "Recarregar a lista de plugins",
          body: "Clique em «Edit» → «Reload list of plugins». O Smartstore reinicia: espere que a página volte a aparecer, a sua loja não responde entretanto.",
          image: "Captura de ecrã do Smartstore: o menu «Edit», «Reload list of plugins» enquadrado"
        },
        install: {
          title: "Instalar o plugin",
          body: "Na lista, encontre «Bitcoin (sattle.me)» e clique em «Install»: o Smartstore põe a sua instalação em espera.",
          image:
            "Captura de ecrã do Smartstore: o plugin Bitcoin (sattle.me) na lista, o seu botão «Install» enquadrado"
        },
        execute: {
          title: "Executar a instalação",
          body: "Clique em «Execute tasks» no topo da página e, depois, em «OK». O Smartstore reinicia de novo e instala o plugin: espere que a página volte a aparecer.",
          image:
            "Captura de ecrã do Smartstore: a página dos plugins, o seu botão «Execute tasks» enquadrado"
        },
        open: {
          title: "Abrir as definições",
          body: "Sob «Bitcoin (sattle.me)», clique no botão da roda dentada e, depois, em «Configure». Também encontra as suas definições em «Configuration» → «Payment methods», com o nome «Bitcoin».",
          image:
            "Captura de ecrã do Smartstore: o plugin Bitcoin (sattle.me), instalado, a sua roda dentada e «Configure» enquadrados"
        },
        save: {
          title: "Colar a chave e guardar",
          body: "Cole a chave em «Integration key» e clique em «Save» no topo da página: o plugin verifica-a e, depois, nunca mais a mostra. «Time to pay (minutes)» é o tempo que o cliente tem para pagar uma fatura: de 1 a 60 minutos, 15 por predefinição.",
          image:
            "Captura de ecrã do Smartstore: as definições de Bitcoin (sattle.me), o campo «Integration key» e «Save» enquadrados"
        },
        activate: {
          title: "Ativar o método de pagamento",
          body: "Abra «Configuration» → «Payment methods» e clique em «Activate» sob «Bitcoin»: a sua loja só o propõe no pagamento depois de ativado.",
          image:
            "Captura de ecrã do Smartstore: os métodos de pagamento, o botão «Activate» de Bitcoin enquadrado"
        },
        timezone: {
          title: "Definir o fuso horário da sua loja",
          body: "Em «Configuration» → «Settings», escolha o seu «Default store time zone» e guarde: a página de pagamento indica nele até quando o cliente pode pagar. Sem ele, o Smartstore usa o do seu servidor, muitas vezes UTC."
        },
        check: {
          title: "Verificar a sua loja",
          body: "No passo do pagamento, os seus clientes já podem escolher «Bitcoin». Depois de confirmada a encomenda, pagam-na numa página da sua loja lendo um código QR: em Lightning abaixo de cerca de 1000 sats, em Lightning ou onchain acima. Um pagamento onchain paga a encomenda após 3 confirmações, cerca de 30 minutos, mais com comissões baixas. O Smartstore também verifica os pagamentos a cada minuto, mesmo com a página de pagamento fechada, desde que as suas tarefas agendadas cheguem ao endereço da sua loja. Cada pagamento é um pagamento real em bitcoin, para a sua carteira.",
          image: "Captura de ecrã de uma loja Smartstore: «Bitcoin» no passo do pagamento"
        }
      },
      prestashop: {
        download: {
          title: "Transferir o módulo",
          body: "Transfira o ficheiro do módulo, sattleme.zip, e mantenha-o tal como está, sem o descomprimir. O módulo requer o PrestaShop 9.0, 9.1 ou 9.2, com PHP 8.2 a 8.5.",
          link: "Abrir a página GitHub do módulo",
          file: "Transferir a versão {{version}}"
        },
        upload: {
          title: "Abrir o gestor de módulos",
          body: "No back office do PrestaShop, abra «Modules» → «Module Manager» e, depois, clique em «Upload a module» no topo da página.",
          image:
            "Captura de ecrã do PrestaShop: o gestor de módulos, o seu botão «Upload a module» enquadrado"
        },
        drop: {
          title: "Carregar o ficheiro",
          body: "Largue o ficheiro na janela, ou clique em «select file» e escolha-o: o PrestaShop carrega o módulo e instala-o de imediato.",
          image:
            "Captura de ecrã do PrestaShop: a janela «Upload a module», a sua área para o ficheiro enquadrada"
        },
        open: {
          title: "Abrir as definições",
          body: "Quando o PrestaShop mostrar «Module installed!», clique em «Configure». Também encontra as suas definições em «Modules» → «Module Manager», sob «sattle.me».",
          image:
            "Captura de ecrã do PrestaShop: «Module installed!», o seu botão «Configure» enquadrado"
        },
        save: {
          title: "Colar a chave e guardar",
          body: "Ative «Accept bitcoin payments», cole a chave em «Integration key» e clique em «Save» no fundo da página: o módulo verifica a chave e, depois, nunca mais a mostra. A página indica então «The integration key of», seguido do nome do seu negócio. «Time to pay» é o tempo que o cliente tem para pagar uma fatura: de 1 a 60 minutos, 15 por predefinição.",
          image:
            "Captura de ecrã do PrestaShop: as definições de sattle.me, «Accept bitcoin payments» e o campo «Integration key» enquadrados"
        },
        cron: {
          title: "Agendar as verificações em segundo plano",
          body: "Sob «Background checks», a página dá uma linha para o crontab do seu servidor: adicione-a ao crontab do utilizador do servidor web, ou como tarefa cron no painel do seu alojamento, para que seja executada a cada minuto. O módulo verifica então os pagamentos a cada minuto, mesmo com a página de pagamento fechada. Enquanto não tiver sido executada, a página indica «The background checks never ran: set up the cron.».",
          image:
            "Captura de ecrã do PrestaShop: as definições de sattle.me guardadas, a linha de crontab sob «Background checks» enquadrada"
        },
        check: {
          title: "Verificar a sua loja",
          body: "No passo do pagamento, os seus clientes já podem escolher «Pay with bitcoin». Depois de feita a encomenda, pagam-na numa página da sua loja lendo um código QR: em Lightning abaixo de cerca de 1000 sats, em Lightning ou onchain acima. Um pagamento onchain paga a encomenda após 3 confirmações, cerca de 30 minutos, mais com comissões baixas. Cada pagamento é um pagamento real em bitcoin, para a sua carteira.",
          image: "Captura de ecrã de uma loja PrestaShop: «Pay with bitcoin» no passo do pagamento"
        }
      },
      magento: {
        install: {
          title: "Instalar o módulo",
          body: "No servidor do seu Magento, a partir da pasta raiz do Magento e com o utilizador do servidor web, instale o módulo a partir do Packagist com o Composer e ative-o com estes comandos. O módulo precisa do Magento Open Source 2.4.7, 2.4.8 ou 2.4.9, com PHP 8.2 a 8.5. No modo de programador, «setup:di:compile» e «setup:static-content:deploy» não são necessários.",
          link: "Abrir a página Packagist do módulo"
        },
        open: {
          title: "Abrir as definições",
          body: "No admin do Magento, abra «Stores» → «Configuration», depois «Sales» → «Payment Methods», e expanda «Bitcoin (sattle.me)».",
          image:
            "Captura de ecrã do admin do Magento: os métodos de pagamento, «Bitcoin (sattle.me)» destacado"
        },
        save: {
          title: "Colar a chave e guardar",
          body: "Defina «Enabled» como «Yes», cole a chave em «Integration key» e clique em «Save Config» no topo da página: o módulo verifica a chave e, depois, nunca mais a mostra. «Connected to» mostra então o nome do seu negócio. «Time to pay (minutes)» é o tempo que o cliente tem para pagar uma fatura: de 1 a 60 minutos, 15 por predefinição.",
          image:
            "Captura de ecrã do admin do Magento: as definições de Bitcoin (sattle.me), «Enabled» e o campo «Integration key» destacados"
        },
        cron: {
          title: "Verificar o cron do Magento",
          body: "O módulo verifica os pagamentos a cada minuto, mesmo com a página de pagamento fechada, através do cron do Magento, que também cancela as encomendas que ficaram por pagar. Um Magento em produção já o executa; se o seu não, instale-o a partir da pasta raiz do Magento, com o utilizador do servidor web, com este comando."
        },
        check: {
          title: "Verificar a sua loja",
          body: "No passo do pagamento, os seus clientes já podem escolher «Bitcoin». Depois de feita a encomenda, pagam-na numa página da sua loja lendo um código QR: em Lightning abaixo de cerca de 1000 sats, em Lightning ou onchain acima. Um pagamento onchain paga a encomenda após 3 confirmações, cerca de 30 minutos, mais com comissões baixas. Cada pagamento é um pagamento real em bitcoin, para a sua carteira.",
          image: "Captura de ecrã de uma loja Magento: «Bitcoin» no passo do pagamento"
        }
      }
    },
    assistant: {
      row: "Fazer as minhas faturas com uma IA",
      rowDetail: "Claude, ChatGPT… fazem as suas faturas",
      title: "Assistente de IA",
      lead: "O seu assistente de IA faz as faturas do seu negócio, numeradas com as suas, com o link de pagamento e o PDF, e diz-lhe quando estão pagas. Nunca gasta nada.",
      hosted: {
        title: "No Claude, ChatGPT…",
        detail: "Pronto a usar, alojado pela sattle.me",
        badge: "O mais simples"
      },
      desktop: { title: "No Claude Desktop", detail: "A chave fica no seu computador" },
      selfHosted: {
        title: "No seu próprio servidor",
        detail: "O seu código aberto, no GitHub",
        badge: "Para especialistas"
      },
      hostedSteps: {
        add: {
          title: "Adicione o conector",
          claude:
            "No Claude, este botão abre a adição do conector, já preenchida: verifique-a e confirme.",
          other:
            "No ChatGPT ou noutra app de IA, adicione um conector personalizado (servidor MCP) com este endereço, tal como está:"
        },
        addClaude: "Adicionar ao Claude",
        openChatGpt: "Abrir o ChatGPT",
        copy: "Copiar o endereço",
        copied: "Endereço copiado",
        copyFailed: "Não foi possível copiar o endereço",
        connect: {
          title: "Ligue-se",
          body: "A app abre uma página da sattle.me que pede a chave do assistente. Essa página indica para onde o vai levar de volta: continue apenas se for a sua app de IA."
        }
      },
      desktopSteps: {
        download: {
          title: "Descarregue a extensão",
          body: "O ficheiro «.mcpb» da versão mais recente.",
          link: "A extensão em github.com",
          file: "Transferir a versão {{version}}"
        },
        open: {
          title: "Abra-a",
          body: "Abra o ficheiro: o Claude Desktop instala o assistente e pede a sua chave."
        }
      },
      selfHostedSteps: {
        install: {
          title: "Instale o servidor",
          body: "O mesmo servidor MCP da sattle.me, numa máquina sua ou do seu prestador, com Docker. O seu código aberto e o guia de instalação estão no GitHub.",
          link: "sattleme/mcp-server no github.com"
        },
        trust: {
          title: "Este servidor vê as suas faturas",
          body: "Quem o gere vê a chave do assistente e as faturas que faz: nomes e moradas dos seus clientes, montantes. Se deixar de confiar, remova o assistente: para de imediato."
        },
        add: {
          title: "Adicione o conector",
          body: "Quando o servidor estiver online, adicione o seu endereço como conector personalizado na sua app de IA (Claude, ChatGPT…)."
        },
        connect: {
          title: "Ligue-se",
          body: "A app abre uma página do seu servidor que pede a chave do assistente. Essa página indica para onde o vai levar de volta: continue apenas se for a sua app de IA."
        }
      },
      keyStep: {
        title: "Criar a chave do assistente",
        leadHosted: "Faça-o quando a página da sattle.me a pedir: só é mostrada uma vez.",
        leadDesktop: "Faça-o quando o Claude Desktop a pedir: só é mostrada uma vez.",
        leadSelfHosted: "Faça-o quando a página do seu servidor a pedir: só é mostrada uma vez.",
        name: "Nome do assistente",
        namePlaceholder: "Claude da Alice",
        nameHint: "Aparece na sua carteira ao lado das faturas dele.",
        permissionsTitle: "O que este assistente poderá fazer",
        nonePicked: "Ative pelo menos uma autorização para criar a chave.",
        powerTitle: "Nunca permite gastar",
        power: {
          hosted: "Cole-a apenas na página da sattle.me, nunca numa conversa.",
          desktop: "Cole-a apenas no Claude Desktop, nunca numa conversa.",
          selfHosted: "Cole-a apenas na página do seu servidor, nunca numa conversa."
        }
      },
      keySheet: {
        once: "Só é mostrada uma vez: copie-a agora. Não poderá voltar a ser mostrada, nem com a sua passkey. Se a perder, retire o assistente e crie outro.",
        unpublished:
          "Ainda não foi possível publicar o assistente {{name}} nos seus relays. Será publicado no próximo desbloqueio com a sua passkey, com ligação à internet: até lá, não pode fazer nada.",
        secret:
          "Mantenha-a secreta. Se tiver sido divulgada, retire o assistente e crie outro: as faturas já feitas continuam pagáveis.",
        pasteHosted:
          "Cole-a na página da sattle.me. Depois peça, por exemplo: «Faz uma fatura à Dupont SA por 3 dias de consultoria a 1200 CHF, com vencimento a 30 dias.»",
        pasteDesktop:
          "Cole-a no campo «Assistant key» do Claude Desktop. Depois peça, por exemplo: «Faz uma fatura à Dupont SA por 3 dias de consultoria a 1200 CHF, com vencimento a 30 dias.»",
        pasteSelfHosted:
          "Cole-a na página do seu servidor. Depois peça, por exemplo: «Faz uma fatura à Dupont SA por 3 dias de consultoria a 1200 CHF, com vencimento a 30 dias.»",
        pasteHostedExport:
          "Cole-a na página da sattle.me. Depois peça, por exemplo: «Exporta as transações do mês passado em CSV para o meu contabilista.»",
        pasteSelfHostedExport:
          "Cole-a na página do seu servidor. Depois peça, por exemplo: «Exporta as transações do mês passado em CSV para o meu contabilista.»",
        pasteDesktopExport:
          "Cole-a no campo «Assistant key» do Claude Desktop. Depois peça, por exemplo: «Exporta as transações do mês passado em CSV para o meu contabilista.»"
      },
      created: "Assistente de IA · criado a {{date}}",
      createdExporting: "Assistente de IA · criado a {{date}} · exporta as suas transações",
      createdExportOnly:
        "Assistente de IA · criado a {{date}} · exporta as suas transações, sem faturas",
      createdNoInvoices: "Assistente de IA · criado a {{date}} · sem faturas",
      invoicing: {
        switch: "Fazer faturas",
        switchHint:
          "Ao ativá-lo, autoriza este assistente de IA a fazer faturas em nome do seu negócio, numeradas com as suas, e a ler as que fez, com os nomes e moradas dos seus clientes. Esta escolha não poderá ser alterada para esta chave."
      },
      export: {
        allow: "Permitir exportar as transações",
        withdraw: "Retirar a exportação das transações",
        switch: "Acesso às suas vendas e envios",
        switchHint:
          "Ao ativá-lo, autoriza este assistente de IA a ler as vendas e os envios do seu negócio, para os exportar. Nunca poderá gastar.",
        suspended:
          "Temporariamente indisponível: o acesso dos assistentes de IA às suas vendas e envios voltará a ser oferecido numa próxima versão.",
        allowDialog: {
          title: "Permitir que {{name}} exporte as suas transações?",
          body: "{{name}} poderá ler as vendas e os envios de {{business}} registados nos seus relays e exportá-los como «$t(navigation.destinations.wallet) › $t(walletExport.open)». Os pagamentos recebidos sem venda (diretamente no seu endereço Lightning ou na sua carteira) não estão incluídos. Nunca poderá gastar. Se retirar a autorização, deixará de exportar, mas uma cópia da sua chave feita até lá poderá continuar a ler as suas vendas registadas antes.",
          confirm: "Permitir"
        },
        withdrawDialog: {
          title: "Retirar a exportação a {{name}}?",
          body: "{{name}} deixará de poder exportar as transações de {{business}}. O que já exportou fica na sua aplicação de IA.",
          confirm: "Retirar a exportação"
        },
        allowedTitle: "Exportação permitida",
        allowedBody: "{{name}} pode exportar as suas transações",
        withdrawnTitle: "Exportação retirada",
        withdrawnBody: "{{name}} já não pode exportar as suas transações",
        unreachable:
          "Não foi possível publicar a autorização. Verifique a sua ligação à internet e tente novamente",
        createFailedTitle: "Exportação ainda não permitida",
        createFailed:
          "{{name}} foi criado, mas não foi possível permitir a exportação. Tente novamente a partir da lista de integrações"
      },
      remove: "Retirar o assistente",
      removeDialog: {
        title: "Retirar {{name}}?",
        body: "{{name}} deixará de fazer faturas para {{business}}. As que fez continuam pagáveis até ao vencimento, e na sua carteira.",
        confirm: "Retirar o assistente",
        doneTitle: "Assistente retirado",
        doneBody: "{{name}} deixará de fazer faturas."
      }
    },
    keySheet: {
      title: "Chave de {{name}}",
      keyLabel: "Chave secreta",
      once: "Só é mostrada uma vez: copie-a agora. Não poderá voltar a ser mostrada, nem com a sua passkey. Se a perder, retire a integração e crie outra.",
      unpublished:
        "Ainda não foi possível publicar {{name}} nos seus relays. Será publicada no próximo desbloqueio com a sua passkey, com ligação à internet: até lá, o seu servidor não a encontra.",
      secret:
        "Mantenha-a secreta, só nos servidores dessa loja: nunca numa página web, numa app nem para outra loja. Não permite gastar os seus fundos. Se tiver sido divulgada, retire a integração e crie outra.",
      copy: "Copiar a chave",
      copied: "Chave copiada",
      copyFailed: "Não foi possível copiar a chave. Selecione-a e depois copie-a.",
      done: "Concluir"
    },
    removeDialog: {
      title: "Retirar {{name}}?",
      body: "A sua chave deixará de poder criar pedidos de pagamento para {{business}}. Um pedido já mostrado continua a poder ser pago até terminar, e as suas vendas passadas ficam na carteira.",
      confirm: "Retirar a integração",
      doneTitle: "Integração retirada",
      doneBody: "A chave de {{name}} já não cria pedidos de pagamento."
    },
    pendingDialog: {
      title: "{{name}} tem pagamentos em curso",
      unknownTitle: "Pagamentos de {{name}} não verificados",
      lead: "Aguarde que os pagamentos de {{name}} sejam definitivos antes de a retirar, para que cada uma das suas vendas fique em seu nome.",
      unknownLead:
        "Não foi possível verificar se os pagamentos de {{name}} são definitivos. Aguarde que o sejam antes de a retirar, para que cada uma das suas vendas fique em seu nome.",
      open_one: "{{count}} pedido de pagamento ainda aberto, até às {{time}} no máximo.",
      open_other: "{{count}} pedidos de pagamento ainda abertos, até às {{time}} no máximo.",
      confirming_one:
        "{{count}} pagamento Bitcoin a aguardar confirmação (3 confirmações, cerca de trinta minutos).",
      confirming_other:
        "{{count}} pagamentos Bitcoin a aguardar confirmação (3 confirmações, cerca de trinta minutos).",
      end: "Tente novamente depois.",
      forceNote:
        "Se não puder aguardar (a sua chave foi divulgada, por exemplo), retire-a mesmo assim: os seus pagamentos continuam a chegar à sua carteira, mas os que não viu antes de ser retirada não ficarão em seu nome.",
      force: "Retirar mesmo assim",
      retry: "Tentar novamente",
      close: "Fechar"
    },
    failedTitle: "Ação impossível",
    unreachableTitle: "Sem ligação",
    errors: {
      noAccount: "Desbloqueie este ponto de venda com a sua passkey para gerir as integrações.",
      tooMany: "A sua conta já tem {{max}} integrações. Retire uma para criar outra.",
      tooManyAssistants: "A sua conta já tem {{max}} assistentes. Retire um para criar outro.",
      invalidName: "Introduza o nome da integração.",
      unreachable:
        "Não foi possível publicar a integração. Verifique a sua ligação à internet e tente novamente.",
      removeUnreachable:
        "Não foi possível publicar a remoção. Verifique a sua ligação à internet e tente novamente.",
      removeFailed: "Não foi possível guardar a remoção. Tente novamente.",
      removalUnsaved:
        "A chave desta integração já não cria pedidos de pagamento, mas não foi possível guardar a remoção. Tente novamente: também será guardada da próxima vez que abrir a sua conta.",
      exportNewer:
        "Uma versão mais recente da app alterou este assistente. Atualize a app para o alterar"
    }
  },
  paymentPages: {
    title: "Páginas de pagamento",
    others: "Lojas e ferramentas",
    used: "{{used}} de {{max}}",
    create: "Criar uma página de pagamento",
    lead: "Um link e um código QR que nunca mudam. Os seus clientes pagam quando quiserem.",
    full: "Tem {{max}} páginas, o máximo. Elimine uma para criar outra.",
    freeAmount: "Montante livre",
    fixedPrice: "Preço fixo",
    amount: "Montante",
    detail: "{{price}} · criada a {{date}}",
    lightningOnly: "As novas vendas só podem ser pagas por Lightning.",
    lightningOnlyShort: "Só pode ser paga por Lightning.",
    form: {
      title: "Nova página de pagamento",
      name: "Nome",
      nameHint: "Acompanha cada pagamento na sua carteira.",
      freeHint: "O seu cliente escreve o montante a pagar.",
      price: "Preço",
      priceHint: "O preço já não poderá ser alterado. Para outro preço, crie outra página.",
      submit: "Criar a página",
      failed:
        "Não foi possível criar a página. Verifique a sua ligação à internet e tente novamente."
    },
    panel: {
      code: "Código QR da página «{{name}}»",
      note: "Este link e este código QR nunca mudam: pode imprimi-los.",
      copy: "Copiar",
      share: "Partilhar",
      copied: "Link copiado",
      copyFailed: "Não foi possível copiar o link",
      remove: "Eliminar a página"
    },
    removal: {
      title: "Eliminar «{{name}}»?",
      body: "O seu link e o seu código QR deixarão de permitir pagar, mesmo impressos. Os pagamentos já recebidos ficam na sua carteira. É definitivo.",
      confirm: "Eliminar",
      done: "Página eliminada",
      failedTitle: "Não foi possível eliminar a página",
      failed: "Verifique a sua ligação à internet e tente novamente.",
      unsaved:
        "O seu link já não permite pagar, mas continua na lista. Tente novamente: também sairá dela da próxima vez que abrir a sua conta."
    },
    relaysNotice:
      "O código QR impresso de uma página de pagamento segue no máximo {{moves}} alterações de relays. Para além disso, deixa de levar à página: imprima-o de novo."
  },
  articles: {
    add: "Adicionar um artigo",
    loading: "A carregar os seus artigos…",
    guide: {
      title: "Venda com poucos toques",
      lead: "Crie uma vez as suas bebidas, pratos e sobremesas: aparecem na sua caixa e na dos seus funcionários.",
      create: {
        title: "Crie os seus artigos",
        caption:
          "Um nome, um preço, uma fotografia. Leia um código de barras para preencher a ficha mais depressa.",
        captionNoScan: "Um nome, um preço, uma fotografia."
      },
      tap: {
        title: "Toque-lhes na caixa",
        caption:
          "Passe para «$t(pos.mode.articles)»: cada toque junta o artigo ao cesto. Na app do telemóvel, também pode ler o seu código de barras."
      },
      cash: {
        title: "Cobre o cesto",
        caption: "O total calcula-se sozinho: o seu cliente lê o código QR e paga."
      }
    },
    offline: "Nenhum relé respondeu. Verifique a ligação e volte a este ecrã.",
    newer: "Alguns artigos vêm de uma versão mais recente da app: atualize a app para os ver.",
    openHint: "Abre o artigo para o alterar ou eliminar.",
    saved: {
      title: "Artigo guardado",
      body: "{{name}} está nos seus artigos."
    },
    changed: {
      title: "Artigo alterado",
      body: "{{name}} está atualizado."
    },
    removed: {
      title: "Artigo eliminado",
      body: "{{name}} já não está nos seus artigos."
    },
    removeDialog: {
      title: "Eliminar {{name}}?",
      body: "O artigo desaparece dos seus artigos, em todos os seus dispositivos. Esta ação é definitiva.",
      confirm: "Eliminar o artigo"
    },
    form: {
      title: "Novo artigo",
      editTitle: "Alterar o artigo",
      scan: "Digitalizar",
      addPhoto: "Adicionar uma foto",
      changePhoto: "Alterar a foto",
      preparingPhoto: "A preparar a foto…",
      dropPhoto: "Arraste uma foto para aqui",
      choosePhoto: "ou escolha um ficheiro",
      photoMenu: "Foto do artigo",
      takePhoto: "Tirar uma foto",
      pickPhoto: "Escolher das suas fotos",
      nameLabel: "Nome",
      namePlaceholder: "Nome do artigo",
      priceLabel: "Preço",
      priceInvalid: "Introduza um preço como 4,80",
      descriptionLabel: "Descrição",
      descriptionPlaceholder: "Ingredientes, formato, alergénios",
      addDescription: "Adicionar uma descrição",
      fromOpenFoodFacts: "· do Open Food Facts",
      searching: "· a procurar no Open Food Facts",
      save: "Guardar o artigo",
      saveChanges: "Guardar as alterações",
      remove: "Eliminar o artigo"
    },
    scanner: {
      title: "Digitalizar um código de barras",
      aim: "Aponte para o código de barras",
      lead: "O nome e a foto vêm do Open Food Facts. Só terá de definir o preço.",
      leadNoLookup: "Terá de introduzir o nome, a foto e o preço.",
      manual: "Introduzir sem código de barras",
      denied: "Permita o acesso à câmara para digitalizar um código de barras.",
      // The web app: the browser's own settings (BarcodeScanner.tsx).
      deniedWeb:
        "Permita a câmara para este site nas definições do navegador (o cadeado ao lado do endereço) e depois toque em «Permitir a câmara».",
      allow: "Permitir a câmara",
      settings: "Abrir as definições",
      unavailable: "Não foi possível iniciar a câmara. Este dispositivo pode não ter uma.",
      engineFailed:
        "Não foi possível carregar o leitor de códigos de barras. Verifique a ligação à internet e tente de novo.",
      retry: "Tentar de novo",
      notFoundTitle: "Produto não encontrado",
      notFoundBody: "Este código de barras não é reconhecido. Introduza o nome do artigo.",
      unreachableTitle: "Não foi possível procurar o produto",
      unreachableBody: "Digitalize novamente daqui a pouco ou introduza o nome do artigo."
    },
    errors: {
      title: "Artigo não guardado",
      changeTitle: "Artigo não alterado",
      removeTitle: "Artigo não eliminado",
      noAccount: "Desbloqueie a app com a sua passkey e tente novamente.",
      invalid: "Introduza um nome e um preço.",
      tooMany: "O catálogo está cheio: 500 artigos no máximo.",
      unreachable: "Responderam poucos relés. Verifique a ligação e tente novamente.",
      photoDenied:
        "Permita o acesso às suas fotos nas definições do dispositivo e tente novamente.",
      cameraDenied: "A câmara não abre. Permita-a nas definições do dispositivo e tente novamente.",
      photoUnreadable: "Esta imagem não pode ser usada. Escolha outra."
    }
  },
  activity: {
    limited: "Vista limitada às suas operações",
    followUp: "A acompanhar",
    movements: "Movimentos",
    yourMovements: "Os seus movimentos",
    allMovements: "Todos os movimentos",
    allYourMovements: "Todos os seus movimentos",
    dayNet: "Líquido do dia: {{amount}}",
    clearFilter: "{{name}}, retirar o filtro",
    reading: "A carregar as vendas e as faturas…",
    loadFailed:
      "Não foi possível ler a sua atividade. Verifique a sua ligação à internet e tente novamente.",
    empty: "Ainda sem movimentos.",
    noMatch: "Nenhum movimento corresponde aos filtros.",
    showExpired: "Mostrar as expiradas ({{count}})",
    hideExpired: "Ocultar as expiradas",
    showMore: "Ver mais",
    search: {
      placeholder: "Pesquisar um movimento",
      clear: "Limpar a pesquisa",
      count_one: "{{count}} movimento encontrado",
      count_other: "{{count}} movimentos encontrados",
      searching: "A pesquisar em todo o histórico…",
      none: "Nenhum movimento corresponde a «{{query}}».",
      incomplete: "Não foi possível ler uma parte do histórico: podem faltar resultados."
    },
    arrivals_one: "{{count}} movimento novo",
    arrivals_other: "{{count}} movimentos novos",
    expiredHidden: "As faturas expiradas estão ocultas.",
    pendingCredit: {
      awaiting: "ainda não no saldo",
      received: "Pagamento recebido",
      confirmed: "confirmado",
      credit: "Crédito no seu saldo",
      waiting: "pendente",
      fees: "O crédito deste pagamento no seu saldo custa neste momento mais de {{fee}}, o nosso limite. Será feito automaticamente quando esse custo já não o ultrapassar, quando abrir a sua carteira.",
      feesQuoted:
        "O crédito deste pagamento no seu saldo custa neste momento {{price}}, mais do que o nosso limite de {{fee}}. Será feito automaticamente quando esse custo já não o ultrapassar, quando abrir a sua carteira.",
      other:
        "O crédito será feito automaticamente quando abrir a sua carteira. Taxas a descontar: no máximo {{fee}}."
    },
    followUps: {
      open: "Abertas",
      underpaid: "Pagas a menos",
      unconfirmed: "Em confirmação",
      draft: "Rascunhos"
    },
    followUpTitles: {
      open: "Faturas abertas",
      underpaid: "Faturas pagas a menos",
      unconfirmed: "Em confirmação",
      draft: "Rascunhos"
    },
    followUpLabel: "{{name}}: {{count}}, {{total}}",
    rest: "faltam {{amount}}",
    states: {
      open: "Aberta",
      underpaid: "Paga a menos",
      unconfirmed: "Em confirmação",
      draft: "Rascunho",
      expired: "Expirada",
      canceled: "Anulada",
      inProgress: "Em curso",
      failed: "Falhou",
      validating: "Cartão em validação"
    },
    done: {
      paid: "Paga",
      received: "Recebido",
      sent: "Enviado"
    },
    sources: {
      pos: "Ponto de venda",
      link: "Fatura",
      page: "Página de pagamento",
      integration: "Integração",
      receive: "Receção",
      send: "Envio",
      recovered: "Recuperação",
      fees: "Comissões da sattle.me"
    },
    bankCard: {
      label: "Cartão bancário",
      offBalance: "Fora do saldo",
      card: "Cartão",
      stripeReference: "Referência Stripe",
      stripeLink: "Abrir o pagamento {{reference}} no Stripe",
      validatingShort: "Cartão em validação"
    },
    titles: {
      link: "Fatura",
      recovered: "Fundos recuperados",
      mtpSale: "Venda em {{currency}}",
      // Rows copied from the v2 account (src/features/activity/legacy-history.ts).
      payout: "Levantamento para a sua carteira",
      referral: "Comissão de indicação"
    },
    mtpSale: {
      section: "Venda",
      received: "Recebe",
      transferNowNote: "Transferida sozinha, sem esperar pelas outras vendas",
      transferLaterNote:
        "Numa transferência agrupada com as suas outras vendas, a partir de {{threshold}}",
      follow: "Acompanhar a venda",
      followLabel: "Ordem {{order}}, acompanhar a venda"
    },
    you: "Você",
    stamp: "{{day}} · {{time}}",
    columns: {
      date: "Data",
      label: "Descrição",
      source: "Origem",
      by: "Por",
      state: "Estado",
      amount: "Montante",
      sats: "sats"
    },
    detail: {
      date: "Data",
      takenBy: "Cobrado por",
      madeBy: "Criada por",
      message: "Mensagem do cliente",
      rest: "Falta pagar",
      endsAt: "Pagável até",
      payments: "Pagamentos",
      link: "Ligação de pagamento",
      openLink: "Abrir a fatura",
      copyLink: "Copiar a ligação",
      linkCopied: "Ligação copiada",
      accepted: "Aceite em",
      difference: "Diferença aceite",
      acceptedLate:
        "Aceite tarde demais para ser enviada a {{integration}}: lá a encomenda continua expirada. Verifique que está marcada como paga no respetivo painel de administração."
    },
    accept: {
      action: "Aceitar o montante recebido",
      done: "Montante recebido aceite",
      dialog: {
        title: "Aceitar o montante recebido?",
        body: "A venda ficará paga com {{received}}. A diferença de {{difference}} deixará de ser pedida. É definitivo.",
        bodyOrder:
          "A encomenda ficará paga com {{received}}: a sua loja vê-la-á paga quando o pagamento for confirmado. A diferença de {{difference}} deixará de ser pedida. É definitivo.",
        bodyLate:
          "A encomenda ficará paga com {{received}} e a diferença de {{difference}} deixará de ser pedida. Esta aceitação não é transmitida: para {{integration}} a encomenda continua expirada, marque-a também como paga no respetivo painel de administração. É definitivo.",
        confirm: "Aceitar",
        cancel: "Voltar"
      },
      late: {
        title: "A fatura desta encomenda terminou",
        body: "Para {{integration}} a encomenda continua expirada e a sua aceitação não será vista. Se a aceitar aqui, marque-a também como paga no respetivo painel de administração.",
        closingTitle: "A fatura desta encomenda está a terminar",
        closingBody:
          "É tarde demais para que {{integration}} receba a sua aceitação. Se a aceitar aqui, marque-a também como paga no respetivo painel de administração.",
        lapsedBody:
          "A sua aceitação não chegou à maioria dos seus relays antes do fim da fatura: {{integration}} não a verá. Se a aceitar aqui, marque-a também como paga no respetivo painel de administração.",
        yourShop: "a sua loja"
      },
      errors: {
        network: "Não foi possível guardar a aceitação, tente novamente",
        already: "Esta venda já está aceite",
        ended: "Tarde demais para enviar a aceitação à loja: releia antes de aceitar"
      },
      pending:
        "Aceitação a ser guardada: contará quando a maioria dos seus relays a tiver recebido, antes do fim da fatura.",
      blocked: {
        unread:
          "A app ainda não conseguiu verificar junto da maioria dos seus relays se o montante recebido já foi aceite. «$t(activity.accept.action)» aparecerá aqui quando esta verificação estiver feita. Se demorar, use «$t(relays.test)» em «$t(settings.relays)».",
        unmet:
          "O montante recebido foi aceite quando era de {{received}}, mas hoje a app vê menos, por exemplo após a substituição de uma transação. A aceitação voltará a contar assim que este montante for atingido: não se repete.",
        newer:
          "O montante recebido foi aceite com uma versão mais recente da app: atualize a app para ver esta aceitação."
      }
    }
  },
  table: {
    headerHint: "Ordenar e filtrar",
    sortedBy: "ordenado: {{order}}",
    filtered: "filtrado",
    menu: "{{name}}: ordenar e filtrar",
    sort: "Ordenar",
    orders: {
      text: { ascending: "De A a Z", descending: "De Z a A" },
      number: { ascending: "Do menor para o maior", descending: "Do maior para o menor" },
      date: {
        ascending: "Do mais antigo para o mais recente",
        descending: "Do mais recente para o mais antigo"
      }
    },
    show: "Mostrar",
    selectAll: "Selecionar tudo",
    periods: {
      thisWeek: "Esta semana",
      lastWeek: "Semana passada",
      thisMonth: "Este mês",
      lastMonth: "Mês passado",
      thisYear: "Este ano",
      lastYear: "Ano passado",
      older: "Mais antigos"
    },
    value: "{{label}}, {{count}}",
    emptyValue: "Vazio",
    clearFilters: "Limpar os filtros"
  },
  wallet: {
    feesReceived: {
      transfers_one: "{{formatted}} transferência",
      transfers_other: "{{formatted}} transferências",
      older: "Meses anteriores",
      reading: "A ler as comissões recebidas…",
      failed:
        "Não foi possível ler as comissões recebidas. Verifique a sua ligação à internet e tente novamente.",
      empty: "Ainda não foram recebidas comissões."
    },
    balance: "Saldo",
    atLeast: "pelo menos",
    discreet: "Discreto",
    hiddenAmount: "Valor oculto",
    received: "Recebido em 30 dias",
    sent: "Enviado em 30 dias",
    send: "Enviar",
    sell: "Vender",
    sellFrom: "a partir de {{amount}} sats",
    opening: "A abrir a sua carteira…",
    loadFailed:
      "Não foi possível ler a sua carteira. Verifique a sua ligação à internet e tente novamente.",
    retry: "Tentar novamente",
    empty: "Ainda sem movimentos.",
    guide: {
      lead: "Ainda sem movimentos. É assim que chegam:",
      label: "Como chegam os movimentos",
      take: {
        title: "Cobre",
        caption: "Introduza um montante na caixa: o seu cliente lê o código QR e paga."
      },
      receive: {
        title: "Receba",
        caption: "O pagamento chega à sua carteira e aparece aqui, com o nome de quem o cobrou."
      },
      follow: {
        title: "Acompanhe e envie",
        caption:
          "Faturas, ligações de pagamento, transferências: acompanhe tudo aqui. Envie os seus sats quando quiser."
      }
    },
    syncing: "A atualizar…",
    syncingWallet: "A sincronizar a sua carteira…",
    syncLate:
      "Não foi possível atualizar a sua carteira: o saldo e os movimentos apresentados são os deste dispositivo e podem estar incompletos. Verifique a sua ligação à internet.",
    syncLateBlank:
      "Não foi possível sincronizar a sua carteira. Verifique a sua ligação à internet e tente novamente.",
    noRate: "Taxa de câmbio indisponível: alguns montantes apenas em sats.",
    today: "Hoje",
    yesterday: "Ontem",
    meta: "{{time}} · {{kind}}",
    kinds: {
      lightningReceipt: "Receção lightning",
      lightningAddress: "Endereço lightning",
      lightningInvoice: "Fatura lightning",
      bitcoinAddress: "Endereço bitcoin",
      sparkTransfer: "Transferência Spark"
    },
    titles: {
      deposit: "Depósito",
      withdrawal: "Levantamento",
      receipt: "Receção",
      sending: "Envio"
    },
    pills: {
      confirming: "Em confirmação",
      inProgress: "Em curso",
      failed: "Falhou"
    },
    networks: {
      lightning: "Lightning",
      bitcoin: "Bitcoin",
      spark: "Spark"
    },
    detail: {
      date: "Data",
      network: "Rede",
      fee: "Comissões",
      sendFee: "Comissões de envio",
      noFee: "Nenhuma",
      feeReleased: "Parte a converter mantida em bitcoin",
      allConverted: "Tudo é convertido em {{currency}}",
      reference: "Referência",
      copy: "Copiar a referência",
      copied: "Referência copiada",
      recipient: "Destinatário",
      // The contact a sending went to, its name as it was then.
      contact: "Contacto",
      copyAddress: "Copiar o endereço",
      addressCopied: "Endereço copiado",
      close: "Fechar"
    },
    receive: {
      title: "Receber",
      close: "Fechar",
      note: "O seu endereço Lightning permanente: partilhe-o, o montante enviado chega à sua carteira.",
      copy: "Copiar",
      copyAddress: "Copiar o endereço",
      share: "Partilhar",
      copied: "Endereço copiado",
      copyFailed: "Não foi possível copiar",
      network: "Rede",
      lightning: "Lightning",
      onchain: "Onchain",
      onchainNote:
        "O seu endereço bitcoin, válido para sempre. O montante enviado chega à sua carteira após 1 a 3 confirmações, menos {{fee}} de taxa no máximo. Assim que chega um pagamento, um novo endereço substitui-o aqui.",
      onchainFailed:
        "Não foi possível preparar o endereço bitcoin. Verifique a ligação à internet e tente novamente.",
      spark: "Spark",
      sparkNote:
        "O seu endereço Spark permanente: partilhe-o, o montante enviado de outra carteira Spark chega de imediato à sua carteira.",
      sparkBitcoinOnly: "Apenas bitcoin: os tokens (stablecoins…) não são suportados.",
      sparkFailed: "Não foi possível ler o endereço Spark. Tente novamente.",
      received: "Pagamento recebido",
      receivedOnchain: "Pagamento onchain recebido, em confirmação"
    },
    poster: {
      open: "Cartaz para imprimir",
      title: "Cartaz",
      preview: "Pré-visualização do cartaz",
      settings: "Definições do cartaz",
      phrase: "Frase",
      phrases: { tip: "Gorjeta", donation: "Donativo", custom: "Outra" },
      customPhrase: "A sua frase",
      format: "Formato",
      formats: { a4: "Página inteira", a5: "Duas meias páginas" },
      formatHint: "Dois cartazes numa folha A4, para recortar.",
      note: "Para gorjetas e donativos, não para uma venda: estes pagamentos chegam à sua carteira sem montante combinado, sem recibo nem funcionário.",
      print: "Imprimir",
      share: "Partilhar o PDF",
      failed: "Não foi possível preparar o cartaz. Tente novamente.",
      printed: {
        tip: "Deixe uma gorjeta em bitcoin",
        donation: "Faça um donativo em bitcoin",
        how: "Leia com a sua carteira Lightning e escolha o montante."
      }
    },
    fees: {
      each: "Sobre cada pagamento recebido",
      eachConverted: "Sobre cada pagamento recebido, convertido em {{currency}}",
      from: "{{scope}}, a partir de {{date}}"
    },
    // The owner's contacts, in "Send": the list under the field, a contact chosen, its editor.
    contacts: {
      title: "Contactos",
      add: "Novo contacto",
      loading: "A ler os contactos…",
      emptyTitle: "Ainda sem contactos",
      emptyBody: "Guarde os seus destinatários habituais: vai escolhê-los aqui com um gesto.",
      unavailableTitle: "Contactos indisponíveis",
      unavailableBody:
        "Não foi possível lê-los. Verifique a ligação à internet e tente novamente. Pode sempre escrever, colar ou digitalizar um endereço.",
      // Fewer than a majority of the account's relays answered: a contact may be missing.
      partial: "Podem faltar alguns contactos: verifique a ligação à internet e tente novamente.",
      // A contact saved by a newer version of the app on another device.
      newer:
        "Um contacto guardado por uma versão mais recente da app não é mostrado: atualize a app.",
      edit: "Editar o contacto",
      clear: "Mudar de destinatário",
      back: "Voltar",
      // An extended public key's contact: the next address never paid, from the wallet's history.
      keyReading: "A procurar o próximo endereço…",
      keyFailed:
        "Não foi possível ler o histórico da carteira. Verifique a ligação à internet e tente novamente.",
      keyAddress: "Novo endereço n.º {{index}}",
      keyMoved:
        "Este endereço acabou de ser pago a partir de outro dispositivo: nada foi enviado. Verifique o novo endereço e envie.",
      copyAddress: "Copiar o endereço",
      addressCopied: "Endereço copiado",
      // Under the field, for a recipient read that no contact has.
      saveAs: "Guardar como contacto",
      // On the outcome of a sending to a recipient no contact has.
      addFromResult: "Adicionar aos contactos",
      editor: {
        newTitle: "Novo contacto",
        editTitle: "Editar o contacto",
        name: "Nome",
        namePlaceholder: "Alice, Ledger, Fornecedor…",
        destination: "Destino",
        destinationPlaceholder: "Endereço, link LNURL ou chave pública",
        // A Lightning invoice typed: it is paid once.
        invoice: "Escreva um endereço, não uma fatura",
        icon: "Ícone",
        color: "Cor",
        // The icons and colours, for screen readers.
        icons: {
          initial: "Inicial",
          user: "Pessoa",
          users: "Grupo",
          store: "Loja",
          building: "Empresa",
          house: "Casa",
          briefcase: "Trabalho",
          wallet: "Carteira",
          "piggy-bank": "Poupança",
          "shield-halved": "Cofre",
          "mug-hot": "Café",
          truck: "Fornecedor",
          heart: "Pessoa próxima",
          ledger: "Ledger",
          bitbox: "BitBox",
          trezor: "Trezor",
          jade: "Jade",
          coldcard: "Coldcard",
          seedsigner: "SeedSigner"
        },
        colors: {
          orange: "Laranja",
          copper: "Cobre",
          bordeaux: "Bordéus",
          plum: "Ameixa",
          night: "Noite",
          lagoon: "Lagoa",
          fir: "Abeto",
          slate: "Ardósia",
          red: "Vermelho",
          raspberry: "Framboesa",
          orchid: "Orquídea",
          indigo: "Índigo",
          blue: "Azul",
          ocean: "Oceano",
          green: "Verde",
          grass: "Erva"
        },
        scanning: "A procurar o primeiro endereço nunca pago…",
        read_one: "{{formatted}} endereço lido",
        read_other: "{{formatted}} endereços lidos",
        paused: "O explorador pede para aguardar, retoma dentro de {{time}}",
        retrying: "Ligação interrompida, nova tentativa dentro de {{time}}",
        first: "Primeiro endereço a pagar · n.º {{index}}",
        firstHint:
          "Para informação: compare-o com o próximo endereço de receção da carteira do destinatário.",
        tooLong:
          "Mais de {{formatted}} endereços desta chave já foram usados: não foi possível encontrar o primeiro nunca pago.",
        save: "Guardar",
        remove: "Eliminar o contacto",
        removeTitle: "Eliminar «{{name}}»?",
        removeBody:
          "Desaparece dos seus dispositivos. Os envios já feitos mantêm o seu nome no histórico.",
        removeConfirm: "Eliminar",
        removeCancel: "Cancelar",
        errors: {
          noAccount: "Abra a sua conta para guardar um contacto.",
          invalid: "Escreva um nome e um destino válidos.",
          tooMany: "Atingiu 200 contactos: elimine um para adicionar outro.",
          gone: "Este contacto foi eliminado ou alterado por uma versão mais recente da app noutro dispositivo.",
          unreachable:
            "Os relés da sua conta não responderam: nada foi guardado. Verifique a sua ligação à internet e tente novamente."
        }
      }
    },
    sendSheet: {
      intro:
        "Escreva, cole ou digitalize um endereço lightning, uma fatura lightning, um endereço bitcoin ou um endereço Spark.",
      introNoScan:
        "Escreva ou cole um endereço lightning, uma fatura lightning, um endereço bitcoin ou um endereço Spark.",
      // With the owner's contacts listed under the field.
      introContacts:
        "Escolha um contacto, ou escreva, cole ou digitalize um endereço ou uma fatura.",
      introContactsNoScan: "Escolha um contacto, ou escreva ou cole um endereço ou uma fatura.",
      close: "Fechar",
      cancel: "Cancelar",
      recipient: "Destinatário",
      recipientPlaceholder: "Endereço ou fatura",
      recipientPlaceholderContacts: "Nome, endereço ou fatura",
      paste: "Colar",
      scan: "Digitalizar um código QR",
      reading: "A ler o destinatário…",
      kinds: {
        lightningAddress: "Endereço lightning",
        lnurlPay: "Link LNURL",
        bolt11: "Fatura lightning",
        bitcoinAddress: "Endereço bitcoin",
        sparkAddress: "Endereço Spark",
        silentPayment: "Endereço Silent Payments",
        // A contact's: its prefix, "xpub", "ypub" or "zpub".
        extendedKey: "Chave pública estendida ({{prefix}})"
      },
      recipientErrors: {
        unrecognized: "Escreva um endereço ou uma fatura",
        unsupported: "Escreva um endereço ou uma fatura",
        otherNetwork: "Use um endereço da rede principal",
        expired: "Peça uma nova fatura",
        unreachable: "Verifique o endereço lightning",
        lnurlUnreachable: "Tente novamente: o link LNURL não responde",
        lnurlRefused: "Link LNURL recusado pelo seu serviço",
        withdraw: "Este código serve para receber, não para enviar",
        withdrawInvalid: "Levantamento recusado: resposta incoerente do serviço",
        failed: "Verifique a ligação à internet",
        pasteEmpty: "Copie primeiro um endereço ou uma fatura",
        pasteFailed: "Cole no campo com o teclado"
      },
      amount: "Montante",
      switchToSats: "Escrever em sats",
      switchToFiat: "Escrever em {{currency}}",
      available: "Disponível: {{amount}}",
      amountErrors: {
        invalid: "Escreva um montante válido",
        belowMin: "Escreva pelo menos {{amount}}",
        aboveMax: "Escreva no máximo {{amount}}",
        aboveBalance: "Escreva no máximo o saldo disponível",
        feesAboveBalance: "Reduza o montante para cobrir as taxas"
      },
      speed: "Velocidade",
      speeds: {
        fast: "Rápida",
        medium: "Normal",
        slow: "Económica"
      },
      fee: "Taxas estimadas",
      feePreparing: "A calcular as taxas…",
      quoteFailed:
        "Não foi possível calcular as taxas. Verifique a ligação à internet e tente novamente.",
      balanceAfter: "Saldo após o envio",
      expiresIn: "Expira em",
      send: "Enviar {{amount}}",
      pay: "Pagar {{amount}}",
      confirming: "Confirme com a sua passkey…",
      sending: "A enviar…",
      sendFailed:
        "O envio não foi concluído. Verifique a ligação à internet e tente novamente: o pagamento só sairá uma vez.",
      recordFailed:
        "Os relés da sua conta não responderam: nada foi enviado. Verifique a sua ligação à internet e tente novamente.",
      noRate: "A cotação do bitcoin está indisponível: escreva o montante em sats.",
      withdraw: {
        title: "Receber",
        kind: "Levantamento Lightning (LNURL)",
        service: "Serviço",
        description: "Descrição",
        quoted: "«{{text}}»",
        bounds: "De {{min}} a {{max}}",
        submit: "Receber {{amount}}",
        requesting: "A pedir…",
        received: "Pagamento recebido",
        pendingTitle: "Pedido enviado",
        pendingBody:
          "O pagamento ainda não chegou. Aparecerá em Movimentos assim que for recebido.",
        errors: {
          refusedTitle: "Recusado pelo serviço",
          refused: "Este código pode já ter sido usado ou ter expirado.",
          invalid: "A resposta do serviço é incoerente: nada foi pedido.",
          notSent:
            "Não foi possível preparar o pedido: nada foi pedido ao serviço. Verifique a ligação à internet e tente novamente.",
          uncertain:
            "O serviço não confirmou o pedido. Se lhe chegou, o pagamento aparecerá em Movimentos: verifique-os antes de digitalizar novamente."
        }
      },
      result: {
        completedTitle: "Envio efetuado",
        onchainTitle: "Pagamento enviado",
        onchainBody:
          "A rede Bitcoin ainda tem de confirmar a transação: o seu estado aparece na lista de movimentos.",
        pendingTitle: "Envio em curso",
        pendingBody:
          "O pagamento está a caminho. Esta janela atualiza-se sozinha; fechá-la não cancela o envio.",
        stalledTitle: "Ainda em curso",
        stalledBody: "O seu estado final aparecerá na lista de movimentos.",
        failedTitle: "O envio falhou",
        failedBody: "Verifique o destinatário e o saldo e tente novamente.",
        recipientTo: "para {{recipient}}",
        recipientSent: "para {{recipient}}",
        done: "Concluir"
      },
      scanHint:
        "Aponte para o código QR de uma fatura lightning, de um endereço lightning ou de um endereço bitcoin.",
      scanType: "Escrever",
      scanDenied: "Permita o acesso à câmara para digitalizar um código QR.",
      scanAllow: "Permitir a câmara",
      scanSettings: "Abrir as definições"
    }
  },
  sell: {
    title: "Vender",
    back: "Voltar",
    retry: "Tentar novamente",
    busy: {
      starting: "A ler a sua conta Mt Pelerin…",
      reading: "A ler a sua conta Mt Pelerin…",
      sendingCode: "A enviar o código…",
      checkingCode: "A verificar o código…",
      savingProfile: "A guardar…",
      provingAddress: "A verificar a sua carteira…",
      addingAccount: "A adicionar a conta…",
      savingAccount: "A guardar a conta…",
      loggingOut: "A terminar sessão…"
    },
    failures: {
      offline:
        "O serviço de venda não responde. Verifique a sua ligação à internet e tente novamente",
      server:
        "O serviço de venda enviou uma resposta ilegível. Tente novamente dentro de instantes",
      refused: "O pedido foi recusado",
      codeRefused: "Este código não é o correto",
      codeExpired: "Este código expirou: peça um novo",
      unproven:
        "Não foi possível verificar a sua carteira junto da Mt Pelerin. Tente novamente dentro de instantes; se persistir, contacte o apoio",
      malformed: "A fatura da venda não é a esperada: nada foi pago",
      otherNetwork: "A fatura da venda não é a esperada: nada foi pago",
      otherAmount: "A fatura da venda não é a esperada: nada foi pago",
      expired: "A fatura da venda expirou: nada foi pago",
      payment: "O pagamento não saiu. Tente novamente",
      record:
        "Os relés da sua conta não responderam: nada foi vendido. Verifique a sua ligação à internet e tente novamente",
      ibanTaken: "Este IBAN já está registado noutra conta Mt Pelerin",
      accountKnown: "Esta conta já está entre as suas contas bancárias, nesta moeda",
      accountUnchanged:
        "A Mt Pelerin não alterou esta conta: os seus dados continuam a ser os apresentados. Contacte a Mt Pelerin para os alterar"
    },
    sessionLost: "A sua sessão Mt Pelerin expirou: volte a ligar-se",
    intro: {
      title: "Vender com a Mt Pelerin",
      lead: "A Mt Pelerin, intermediário financeiro suíço, compra os seus sats e transfere os francos para a sua conta bancária.",
      phoneLead: "A sua conta Mt Pelerin abre-se com o seu número.",
      phone: "Número de telefone",
      phoneHint: "A Mt Pelerin envia-lhe um código por SMS",
      sendCode: "Receber o código",
      dialCountry: "País do número",
      dialCodeOf: "País do número: {{country}}, {{code}}"
    },
    code: {
      title: "Introduza o seu código",
      lead: "A Mt Pelerin acabou de lho enviar por SMS para o {{phone}}.",
      label: "Código de 6 dígitos",
      notReceived: "Não recebeu?",
      resend: "Reenviar o código",
      submit: "Validar"
    },
    profile: {
      title: "O seu e-mail",
      lead: "A Mt Pelerin precisa dele para abrir a sua conta. Envia-lhe para lá o recibo de cada venda.",
      email: "E-mail",
      emailInvalid: "Introduza um e-mail válido",
      phone: "Número de telefone",
      phoneInvalid: "Introduza um número válido, com o indicativo",
      phoneCaption: "O número da sua conta Mt Pelerin",
      submit: "Continuar"
    },
    bank: {
      title: "Para onde transferir os seus {{currency}}",
      lead: "A conta para onde as suas vendas são transferidas. É sua ou da sua empresa.",
      none: "Nenhuma conta bancária registada por agora",
      add: "Adicionar uma conta"
    },
    accountForm: {
      title: "Adicionar uma conta",
      submit: "Adicionar esta conta"
    },
    accountEdit: {
      title: "Editar a conta",
      lead: "Para outro IBAN ou outra moeda, adicione uma conta.",
      submit: "Guardar"
    },
    payoutCurrency: {
      label: "Moeda das transferências",
      swift:
        "Transferência internacional (SWIFT): um dia útil ou mais. Os bancos intermediários podem cobrar taxas, de alguns dólares a várias dezenas"
    },
    accounts: {
      title: "Contas bancárias",
      lead: "As suas vendas só são transferidas para estas contas.",
      add: "Adicionar uma conta",
      fromSettings: "Definições",
      pending: "Pendente",
      editHint: "Editar o nome e a morada do titular",
      // Accounts Mt Pelerin listed that the app cannot read (guards.ts): never offered.
      unreadable_one: "{{count}} outra conta não pôde ser lida: não é proposta",
      unreadable_other: "{{count}} outras contas não puderam ser lidas: não são propostas",
      // Mt Pelerin lacks a line of its holder's address: offered all the same.
      incompleteAddress: "Morada incompleta"
    },
    addressTaken: {
      title: "Endereço já registado",
      body: "O seu endereço Lightning está registado noutra conta Mt Pelerin. Ligue-se com o número dessa conta.",
      switch: "Mudar de conta"
    },
    ibanTaken: {
      switch: "Mudar de número"
    },
    unavailable: "A venda de sats por Lightning não está disponível por agora",
    sale: {
      amount: "Montante",
      available: "Disponível: {{amount}}",
      change: "Mudar",
      fee: "Taxas de venda",
      receive: "Recebe cerca de",
      estimating: "A calcular…",
      estimateFailed: "Indisponível",
      pending: "Pendente",
      pendingBalance: "Saldo: {{amount}}",
      pendingSale: "Esta venda: {{amount}}",
      pendingGauge: "{{balance}} pendentes, mais {{sale}} desta venda, de {{threshold}}",
      pendingGaugeHeld: "{{balance}} pendentes, de {{threshold}}",
      limitsTitle: "Sem identificação",
      limitLeft: "Restam {{left}} de {{limit}}",
      seeLimits: "Ver os meus limites",
      settings: "Definições da venda",
      quote: "Ver o orçamento",
      aboveMax: "Introduza no máximo {{amount}}",
      aboveBalance: "Introduza no máximo o saldo disponível",
      tooSmall: "Tem de receber pelo menos {{amount}}: aumente o montante",
      transferFee: "Taxa de transferência",
      transfer: "Transferência",
      transferNow: "Imediata",
      transferNowNote: "{{fee}} de taxa de transferência abaixo de {{threshold}}, grátis acima",
      transferLater: "Diferida",
      transferLaterNote:
        "Sem taxa de transferência: numa transferência agrupada com as suas outras vendas, quando atingem {{threshold}}",
      equivalentOf: "o equivalente a {{amount}}",
      chooseAccount: "Para que conta?",
      addAccount: "Adicionar uma conta"
    },
    quote: {
      title: "Orçamento",
      heading: "Recebe {{amount}}",
      lead: "Os seus sats são vendidos e os francos transferidos para a sua conta bancária.",
      selling: "Vende",
      rate: "Cotação",
      ratePrice: "1 BTC = {{price}}",
      fee: "Taxas de venda",
      lightningFee: "Taxas Lightning",
      account: "Para a conta",
      lockedUntil: "Cotação garantida até às {{time}}",
      expired: "A cotação expirou: nada foi vendido",
      refresh: "Atualizar o orçamento",
      sell: "Vender {{amount}}",
      otherOrder: "A cotação recebida não é a pedida: nada foi pago",
      nothingWired: "Esta venda não transferiria nada para a sua conta: nada foi pago",
      unaffordable: "O seu saldo não cobre esta venda e as suas taxas"
    },
    order: {
      heading: "{{amount}} para o seu banco",
      lead: "Venda de {{sats}}, {{date}}. Pode sair deste ecrã: a venda segue o seu curso.",
      leadDated: "Venda de {{date}}. Pode sair deste ecrã: a venda segue o seu curso.",
      received: "Sats recebidos",
      receivedTodo: "Receção dos sats",
      receivedNow: "A receber os sats",
      receivedFailed: "Sats não recebidos",
      transferred: "Transferência para a sua conta",
      held: "Esta venda está a ser verificada: consulte os seus e-mails da Mt Pelerin",
      delayed: "A transferência foi adiada: aguarde-a durante a semana",
      refunded: "Os seus sats estão a ser-lhe devolvidos",
      failed: "Esta venda foi recusada",
      expired: "O orçamento expirou: nada foi vendido",
      reference: "Número da ordem",
      outcomes: {
        awaitingPayment: "A aguardar pagamento",
        expired: "Expirada",
        inProgress: "Em curso",
        delayed: "Adiada",
        held: "Em verificação",
        sent: "Transferida",
        refunded: "Reembolsada",
        failed: "Recusada"
      },
      title: "Venda",
      soldTitle: "Vendido com sucesso",
      soldLead:
        "Os seus {{sats}} estão vendidos: {{amount}} vão ser transferidos para a sua conta.",
      withOthers:
        "Numa transferência agrupada com as suas outras vendas, quando atingem {{threshold}}",
      next: "E agora",
      processing: "Processamento da venda",
      processingNow: "Em processamento",
      processed: "Convertidos em {{currency}}",
      delayChf: "Em 1 dia útil (transferência na Suíça, de segunda a sexta-feira)",
      delayEur: "Em 1 a 2 dias úteis (transferência SEPA)",
      delaySwift: "Um dia útil ou mais (transferência internacional SWIFT)",
      close: "Fechar",
      seeSales: "Ver as suas vendas"
    },
    history: {
      title: "As suas vendas",
      empty: "Nenhuma venda por agora"
    },
    split: {
      quoting: "A fixar a taxa da sua venda…",
      receive: "Recebe",
      title: "Repartição",
      lead: "Desde {{date}}, a sua carteira recebeu {{received}}.",
      kept: "Mantido em bitcoin ({{percent}})",
      share: "Parte a vender ({{percent}})",
      sold: "Vendido agora: {{amount}}",
      lightningFee: "Taxas Lightning, adicionais",
      lightningFeeDeducted: "Taxas Lightning, descontadas da parte",
      deferred:
        "As vendas diferidas são agrupadas e serão transferidas de uma só vez, assim que atingirem {{threshold}}.",
      balance:
        "O seu saldo só permite vender {{amount}}. O resto da parte aguardará a próxima venda.",
      limit:
        "Sem verificação de identidade, as suas vendas estão limitadas a {{limit}} por mês. Venda {{amount}} agora (o resto da parte aguardará a próxima venda), ou identifique-se primeiro para vender a parte toda.",
      sell: "Vender {{amount}}",
      identify: "Identificar-me na Mt Pelerin",
      identifyHeading: "Identifique-se para vender a sua parte",
      identifyLead:
        "A sua parte a vender é de {{due}}. Sem verificação de identidade, as suas vendas estão limitadas a {{limit}} por mês, e esse limite foi atingido.",
      identifyHow:
        "A sua identidade é verificada no site da Mt Pelerin, com o número de telefone da sua conta. Depois de verificada a identidade, a parte toda é-lhe proposta aqui.",
      soldHeading: "Vendido com sucesso",
      soldLead:
        "Os seus {{sats}} foram vendidos por {{amount}}, que se juntam às suas vendas a aguardar transferência.",
      held: "A aguardar transferência",
      payout: {
        title: "Próxima transferência",
        threshold: "a partir de {{threshold}}",
        held: "Já em espera",
        sale: "Esta venda",
        left: "Faltam <strong>{{left}}</strong> de vendas; depois, tudo será transferido para a sua conta bancária.",
        reached: "O limiar foi atingido: tudo será transferido para a sua conta bancária."
      },
      noticeSell: "Vender",
      noticeSee: "Ver",
      setup:
        "A sua repartição prevê {{percent}} em {{currency}}. Configure a venda para vender essa parte.",
      setupOpen: "Configurar a venda"
    },
    auto: {
      title: "Venda automática",
      lead: "A sua repartição prevê {{fiat}} em {{currency}}. A app pode agora vender esta parte sozinha, sem lhe pedir para confirmar cada venda.",
      first: "A primeira venda é feita assim que aceitar, as seguintes a cada desbloqueio da app.",
      bank: "A Mt Pelerin, o nosso parceiro suíço, transfere o montante para a sua conta bancária.",
      fees: "Comissões de venda da Mt Pelerin: {{range}}.",
      change:
        "Pode alterar a sua repartição a qualquer momento em «$t(navigation.destinations.settings)», «$t(settings.groups.payouts)».",
      turnOn: "Ativar a venda automática",
      keepConfirming: "Continuar a confirmar cada venda",
      note: "Se continuar a confirmar, mantém o controlo de cada venda. Até à venda, a parte a converter fica reservada. Poderá ativar a venda automática em «$t(navigation.destinations.settings)», «$t(settings.groups.payouts)».",
      on: "Ativada",
      off: "Desativada",
      offTitle: "Desativar a venda automática?",
      offBody:
        "Confirmará cada venda em «$t(navigation.destinations.wallet)». Até à venda, a parte a converter fica reservada.",
      turnOff: "Desativar",
      soldTitle: "{{sats}} vendidos por {{amount}}",
      soldBody: "Consulte «$t(navigation.destinations.wallet)» para mais informações"
    },
    waiting: {
      title: "A aguardar venda",
      nextUnlock: "No próximo desbloqueio",
      toValidate: "Por confirmar",
      toIdentify: "Identidade por verificar",
      toSetUp: "Venda por configurar",
      notPlanned: "Nenhuma venda prevista",
      keep: "Manter em bitcoin",
      kept: "Mantido em bitcoin",
      keepTitle: "Manter em bitcoin?",
      keepBody: "Estes {{amount}} não serão vendidos: juntam-se ao seu saldo.",
      keepAllBody:
        "{{amount}} aguardam venda. Com {{percent}} em bitcoin, já não serão vendidos: juntam-se ao seu saldo.",
      keepAll: "Manter tudo em bitcoin",
      fee: "Comissão da sattle.me: {{fee}}.",
      limit: "{{amount}} aguardam venda e não podem ser enviados."
    },
    limits: {
      title: "Limites de venda",
      lead: "Sem verificação de identidade, pode vender no máximo:",
      perSale: "Por venda",
      month: "Últimos {{days}} dias",
      year: "Este ano",
      leftUntil: "Restam {{amount}} até {{date}}",
      leftRolling: "Restam {{amount}}: uma venda conta durante {{days}} dias",
      unknown: "Não calculado: uma venda numa moeda diferente do franco",
      feesTitle: "Taxas incluídas",
      identified: "A sua identidade está verificada na Mt Pelerin.",
      noLimit: "Sem limite",
      perMonth: "Por mês",
      perYear: "Por ano",
      identifyHow:
        "Para vender mais, faça verificar a sua identidade no site da Mt Pelerin, com o número de telefone da sua conta.",
      fees: "Conta o montante vendido, antes da dedução das taxas. Calculado a partir das suas vendas.",
      reading: "A ler as suas vendas…",
      read_one: "{{formatted}} venda lida.",
      read_other: "{{formatted}} vendas lidas.",
      readingLong: "Da primeira vez, pode demorar alguns minutos. Pode sair deste ecrã.",
      pausedBody:
        "A Mt Pelerin pede para aguardar: a leitura retoma sozinha. Pode sair deste ecrã.",
      silentBody:
        "A Mt Pelerin não está a responder de momento: a app volta a tentar sozinha. Pode sair deste ecrã."
    },
    settings: {
      title: "Definições da venda",
      account: "Conta Mt Pelerin",
      lightning: "Endereço Lightning",
      verified: "verificada",
      pendingValidation: "pendente",
      banks: "Contas bancárias",
      limits: "Limites de venda",
      history: "As suas vendas",
      logout: "Terminar sessão na Mt Pelerin",
      logoutTitle: "Terminar sessão na Mt Pelerin?",
      logoutBody:
        "Em todos os seus dispositivos. As suas contas e vendas ficam na Mt Pelerin: voltará a encontrá-las ao ligar-se.",
      logoutConfirm: "Terminar sessão",
      cancel: "Cancelar",
      banksCount_one: "{{count}} conta",
      banksCount_other: "{{count}} contas",
      left: "Restam {{amount}}",
      perSale: "{{amount}} por venda",
      salesCount_one: "{{count}} este ano",
      salesCount_other: "{{count}} este ano"
    },
    close: "Fechar"
  },
  walletExport: {
    open: "Exportar",
    title: "Exportar as transações",
    close: "Fechar",
    lead: "As transações concluídas do período: vendas pagas, receções e envios.",
    period: "Período",
    periods: {
      thisMonth: "Este mês",
      lastMonth: "Mês passado",
      thisYear: "Este ano",
      lastYear: "Ano passado",
      custom: "Datas específicas"
    },
    days: "{{first}} – {{last}}",
    from: "De",
    to: "A",
    format: "Tipo de exportação",
    formats: {
      pdf: "Simples (PDF)",
      csv: "Detalhada (CSV)"
    },
    columnsTitle: "Colunas",
    columnsTicked: "{{ticked}} de {{total}}",
    columns: {
      dateAndTime: "Data e hora",
      label: "Descrição",
      source: "Origem",
      by: "Por",
      network: "Tipo de pagamento",
      reference: "Referência",
      bitcoinAmount: "Montante em BTC",
      bitcoinFees: "Comissões em BTC",
      fiatAmount: "Montante em {{currency}}",
      fiatFees: "Comissões em {{currency}}",
      originalAmount: "Montante introduzido",
      originalCurrency: "Moeda introduzida",
      originalPrice: "Preço na moeda introduzida",
      bitcoinPrice: "Preço do bitcoin em {{currency}}",
      remark: "Observação"
    },
    remarks: {
      accepted: "Diferença de {{fiat}} / {{btc}}, aceite pelo proprietário em {{date}} às {{time}}",
      acceptedSats: "Diferença de {{btc}}, aceite pelo proprietário em {{date}} às {{time}}",
      // A sending that paid a sale to Mt Pelerin (its order's amount, less the transfer fee).
      mtpSale: "Venda à Mt Pelerin, ordem {{order}}: {{amount}} para a sua conta bancária",
      mtpSaleFee:
        "Venda à Mt Pelerin, ordem {{order}}: {{amount}} para a sua conta bancária, após {{fee}} de taxa de transferência"
    },
    submit: "Exportar",
    errors: {
      unread:
        "Não foi possível ler as suas vendas. Verifique a sua ligação à internet e tente novamente.",
      receiving:
        "Um pagamento em bitcoin visto por um ponto de venda ainda não chegou à sua carteira. Tente novamente dentro de alguns minutos.",
      failed: "Não foi possível fazer a exportação. Tente novamente."
    },
    pdf: {
      title: "Relatório de transações",
      period: "De {{first}} a {{last}}",
      made: "Emitido a {{date}}",
      summary: "Resumo",
      count: "Número de transações",
      countOf: {
        pos: "das quais ponto de venda",
        link: "das quais faturas",
        page: "das quais páginas de pagamento",
        integration: "das quais integrações",
        receive: "das quais receções",
        fees: "das quais comissões da sattle.me",
        send: "das quais envios"
      },
      received: "Total recebido",
      sent: "Total enviado",
      fees: "Comissões de envio",
      sattleFees: "Comissão da sattle.me",
      feesReceived_one: "do qual comissões da sattle.me recebidas ({{formatted}} transferência)",
      feesReceived_other: "do qual comissões da sattle.me recebidas ({{formatted}} transferências)",
      lines: "Detalhe das transações",
      none: "Nenhuma transação concluída neste período.",
      amount: "Montante ({{unit}})",
      amountMixed: "Montante (moeda)",
      // The price of bitcoin a line's value was made with, under it (ShownRate).
      rate: "1 BTC = {{rate}} {{currency}}",
      valuesNote:
        "Uma venda conta pelo montante introduzido, na sua moeda; o seu preço é esse montante dividido pelos bitcoins recebidos. Qualquer outra transação conta pelo valor dos seus bitcoins ao preço registado no seu pagamento (fonte: CoinGecko). Uma transação sem preço registado não tem valor em moeda: conta apenas nos totais em BTC.",
      // Rows copied from a v2 account among them (src/features/activity/legacy-history.ts).
      valuesNoteImported:
        "Uma venda conta pelo montante introduzido, na sua moeda; o seu preço é esse montante dividido pelos bitcoins recebidos. Qualquer outra transação conta pelo valor dos seus bitcoins ao preço registado no seu pagamento (fonte: CoinGecko; para o histórico recuperado do seu anterior serviço de pagamento, o preço que este registou). Uma transação sem preço registado não tem valor em moeda: conta apenas nos totais em BTC.",
      // A sale to Mt Pelerin among the lines (rowValue).
      mtpSaleNote:
        "Uma venda à Mt Pelerin conta pelo montante da sua ordem, na moeda da transferência, antes da taxa de transferência da Mt Pelerin; o seu preço é esse montante dividido pelos bitcoins vendidos. A sua taxa de transferência é contada nas comissões de envio, em moeda.",
      bridgedNote:
        "Taxas em {{currency}}: as da CoinGecko em {{via}}, convertidas a uma taxa fixa revista todos os anos: {{factors}}.",
      bridgedFactor: "{{factor}} {{currency}} por 1 {{via}}",
      bridgedFactorSince: "{{factor}} {{currency}} por 1 {{via}} desde {{date}}",
      bridgedPegNote:
        "Taxas em {{currency}}: as da CoinGecko em {{via}}, convertidas à paridade fixa de {{factor}} {{currency}} por 1 {{via}}."
    }
  },
  sales: {
    periods: {
      last7: "7 dias",
      last30: "30 dias",
      last90: "90 dias",
      last365: "1 ano"
    },
    show: "Mostrar",
    datesInvalid:
      "A data «$t(walletExport.from)» não pode ser posterior à data «$t(walletExport.to)».",
    refresh: "Atualizar",
    updatedAt: "Atualizado às {{time}}",
    updatedOn: "Atualizado a {{date}} às {{time}}",
    reading: "A ler as suas vendas…",
    empty: "Nenhuma venda neste período.",
    stale: "Não foi possível reler as vendas: os números apresentados são de {{time}}.",
    total: "Total das vendas",
    count: "Número de vendas",
    received: "Recebido em bitcoin",
    value: "Valor em {{currency}}",
    cardApart: "Cartão bancário, fora do total",
    cardUnknown: "Não contado neste período",
    unvalued_one: "Montantes em sats: o valor de {{formatted}} venda não é conhecido.",
    unvalued_other: "Montantes em sats: o valor de {{formatted}} vendas não é conhecido.",
    sales_one: "{{formatted}} venda",
    sales_other: "{{formatted}} vendas",
    span: "de {{first}} a {{last}}",
    bar: "{{date}}: {{amount}}, {{sales}}",
    chart: "Vendas ao longo do tempo",
    methods: "Meios de pagamento",
    sellers: "Vendedores",
    origins: "Origens",
    invoices: "Faturas",
    other: "Outro",
    nobody: "Não atribuído"
  },
  settings: {
    passkey: {
      title: "Passkey",
      description:
        "A sua passkey abre a sua conta. Para a ter noutro gestor de palavras-passe, é ele que a copia, se o souber fazer. Verifique sempre a cópia aqui antes de eliminar a antiga.",
      check: "Verificar uma passkey",
      hint: "Escolha-a na janela que se abre.",
      account: {
        title: "Esta passkey abre esta conta",
        body: "Certifique-se de que escolheu a cópia antes de eliminar a passkey antiga."
      },
      incompleteCopy: {
        title: "Cópia incompleta",
        body: "É uma cópia da sua passkey, mas não abre esta conta: o gestor de palavras-passe não copiou tudo. Guarde a passkey antiga."
      },
      other: {
        title: "Esta passkey não abre esta conta",
        body: "Não elimine a sua passkey atual."
      }
    },
    recovery: {
      group: "Segurança",
      title: "Frase de recuperação",
      description: "As 12 palavras que restauram a sua carteira sem passkey, para anotar em papel.",
      open: "Mostrar",
      lead: "Estas 12 palavras são uma cópia da sua carteira: com elas, qualquer pessoa pode gastar todos os seus fundos, sem a sua passkey.",
      rulesTitle: "Antes de as mostrar",
      rules:
        "Anote-as em papel, por ordem, e guarde-as num local seguro. Não as fotografe nem as guarde em nenhum ficheiro ou mensagem. Não as dê a ninguém: a sattle.me nunca lhas pedirá.",
      reveal: "Mostrar a frase",
      hide: "Ocultar",
      shownNote:
        "Só você deve ver estas palavras. Desaparecem assim que sair deste ecrã ou da aplicação.",
      captureOpen:
        "As capturas de ecrã não são bloqueadas aqui: não faça nenhuma e não grave o ecrã.",
      noPhrase: "Esta carteira não tem frase de recuperação para mostrar.",
      wordLabel: "Palavra {{index}}: {{word}}"
    },
    title: "Definições",
    search: {
      placeholder: "Procurar uma definição",
      count_one: "{{count}} definição",
      count_other: "{{count}} definições",
      empty: "Nenhuma definição encontrada",
      clear: "Limpar a pesquisa"
    },
    businessDescription: "Nome, avatar e logótipo do seu comércio.",
    businessName: "Nome do comércio",
    // The round image of the business, in the app only (`logo` of the settings).
    avatar: "Avatar do comércio",
    changeAvatar: "Alterar o avatar do comércio",
    avatarChange: "Alterar o avatar",
    // The business's full logo, shown to its customers ("Identity").
    fullLogo: {
      title: "Logótipo",
      description:
        "Mostrado aos seus clientes no ecrã de pagamento, nas ligações de pagamento e nas faturas.",
      image: "Logótipo do comércio",
      light: "Tema claro",
      dark: "Tema escuro",
      // After "Dark theme", in a lighter tone: "Dark theme · optional".
      optional: "opcional",
      import: "Importar",
      add: "Adicionar",
      // The dark theme's slot without a logo: its version comes after the logo.
      afterLogo: "Depois do logótipo",
      change: "Alterar",
      remove: "Remover",
      hint: "PNG, JPEG ou SVG, de preferência com fundo transparente. A versão para o tema escuro é opcional: sem ela, o seu logótipo aparece aí sobre um fundo claro.",
      // The apps' menu of where the image comes from.
      menu: "Importar uma imagem",
      pickFile: "Escolher um ficheiro",
      removeTitle: "Remover o logótipo?",
      removeBody:
        "Os seus clientes deixam de o ver. A sua versão para o tema escuro também é removida.",
      savedTitle: "Logótipo guardado",
      savedBody: "Os seus clientes vão vê-lo a partir da próxima venda.",
      darkSavedTitle: "Versão para o tema escuro guardada",
      removedTitle: "Logótipo removido",
      darkRemovedTitle: "Versão para o tema escuro removida"
    },
    contact: {
      title: "Contacto para os seus clientes",
      description:
        "Um endereço de e-mail, um site ou ambos. Os seus clientes veem-nos na página de pagamento das suas ligações e faturas.",
      email: "E-mail",
      emailPlaceholder: "contacto@exemplo.pt",
      website: "Site",
      emailInvalid: "Introduza um endereço de e-mail válido.",
      websiteInvalid: "Introduza um site, por exemplo aminhaloja.pt",
      savedTitle: "Contacto guardado",
      savedBody:
        "Os seus clientes vão vê-lo nas suas páginas de pagamento e nas ligações criadas a partir de agora.",
      removedTitle: "Contacto removido"
    },
    merchant: {
      section: "Perfil de comerciante",
      description:
        "Receba pagamentos em bitcoin com esta app: ponto de venda, faturas, funcionários. A sua carteira principal é criada neste passo.",
      create: "Criar o meu perfil de comerciante",
      failedTitle: "Ponto de venda não preparado",
      doneTitle: "Perfil de comerciante criado",
      doneBody: "Já pode receber pagamentos"
    },
    groups: {
      identity: "Identidade",
      address: "Morada",
      billing: "Faturação",
      charging: "Cobranças",
      printing: "Impressão",
      payouts: "Transferências",
      display: "Visualização",
      network: "Rede",
      // "Account" of "Settings" (the session, the deletion).
      account: "Conta",
      // "Promote my business for free" (src/features/promotion/).
      promotion: "Promoção"
    },
    // The titles of a phone's first screen of "Settings", over each theme's rubrics.
    sections: {
      business: "Negócio",
      payments: "Pagamentos",
      app: "Aplicação"
    },
    // The phone's cards and the computer's tabs of "Settings".
    rubrics: {
      // "Billing": the reference currency, then the default VAT.
      billingSummary: "{{currency}} · IVA {{rate}}",
      chargingBoth: "Lightning e onchain",
      methods: "Métodos de pagamento",
      chargingDescription:
        "O que o ponto de venda, os seus funcionários e as suas integrações propõem ao cliente.",
      lightning: "Lightning",
      lightningCaption: "Sempre proposto, até {{limit}} por fatura; {{beyond}}",
      lightningCaptionUnknown:
        "Sempre proposto, até ao limite do seu endereço Lightning; {{beyond}}",
      lightningLimitFiat: "{{btc}} (cerca de {{fiat}})",
      lightningBeyond: {
        onchain: "acima disso, só é mostrado o endereço onchain",
        refused:
          "acima disso, o ponto de venda recusa a venda enquanto os pagamentos onchain estiverem desativados"
      },
      splitLabel: "Repartição: {{bitcoin}} em bitcoin, {{fiat}} em {{currency}}",
      editRelays: "Alterar os relays",
      promotionSummary: "Dê-se a conhecer gratuitamente"
    },
    unlock: {
      title: "Pedir a biometria para desbloquear a app",
      captionOn: "Sempre que a app abre",
      captionOff: "A app abre sem biometria",
      captionUnavailable: "Nem biometria nem código neste dispositivo",
      section: "Bloqueio da app",
      description:
        "A biometria deste dispositivo, ou o seu código, é pedida sempre que a app abre e sempre que regressa a ela, além do modo caixa.",
      saveFailed: "Esta escolha não foi guardada neste dispositivo. Tente novamente."
    },
    locked: {
      title: "Modo caixa",
      titleCard: "App bloqueada",
      body: "Desbloqueie a app para alterar as suas definições.",
      unlock: "Desbloquear"
    },
    displayCurrency: "Moeda de referência",
    displayCurrencyCardDescription: "Montantes dos seus cartões mostrados na app.",
    displayCurrencyDescription: "Montantes introduzidos no ponto de venda e mostrados na app.",
    amountUnit: {
      title: "Moeda mostrada primeiro",
      description:
        "Em «Carteira» e no histórico dos seus cartões, neste dispositivo. O outro montante é mostrado por baixo.",
      sats: "sats",
      // The card of "Display", after the theme: "CHF first".
      summary: "{{unit}} primeiro",
      savedTitle: "Moeda mostrada primeiro guardada",
      saveFailed: "Esta escolha não foi guardada neste dispositivo. Tente novamente."
    },
    theme: {
      title: "Tema",
      description:
        "Neste dispositivo. «Automático» segue a definição clara ou escura do dispositivo.",
      light: "Claro",
      dark: "Escuro",
      system: "Automático",
      // A rubric's card on a phone ("Display"): the theme chosen.
      summaryLight: "Tema claro",
      summaryDark: "Tema escuro",
      summarySystem: "Tema automático",
      savedTitle: "Tema guardado",
      saveFailed: "Esta escolha não foi guardada neste dispositivo. Tente novamente."
    },
    onchain: "Pagamentos onchain",
    onchainDescription:
      "Confirmação em 10 a 60 minutos. Aplica-se ao ponto de venda, o seu e o dos seus funcionários. As suas faturas e integrações propõem sempre o pagamento onchain.",
    split: "Repartição",
    splitDescription: "Parte mantida em bitcoin: {{bitcoin}} de comissão da sattle.me.",
    splitDescriptionFree:
      "Parte mantida em bitcoin: {{free}} de comissão da sattle.me em vez de {{bitcoin}}, até {{date}}.",
    splitConvertedAuto:
      "Parte convertida: {{fiat}} de comissões de venda da Mt Pelerin, vendida automaticamente quando desbloqueia a app. Até à venda, fica reservada.",
    splitConvertedManual:
      "Parte convertida: {{fiat}} de comissões de venda da Mt Pelerin, vendida quando a aceita em «Carteira». Até à venda, fica reservada.",
    splitShort: "{{percent}} em {{currency}}",
    allBitcoin: "Tudo em bitcoin",
    bankAccount: "Conta bancária",
    noBankAccount: "Nenhuma",
    bankAtMtPelerin: "Na Mt Pelerin",
    relays: "Relays Nostr",
    relaysCount_one: "{{count}} relay",
    relaysCount_other: "{{count}} relays",
    relaysDescription:
      "Servidores Nostr aos quais a app se liga, em todos os dispositivos do comércio.",
    // "Verified domain" of "Identity" (src/features/settings/DomainSettings.tsx).
    domain: {
      title: "Domínio verificado",
      description:
        "O seu nome de domínio aparece nas suas páginas de pagamento e na caixa, junto ao código QR: os seus clientes sabem que estão a pagar ao seu comércio.",
      add: "Adicionar o meu domínio",
      none: "Nenhum domínio associado",
      field: "Nome de domínio",
      placeholder: "exemplo.pt",
      hint: "Sem https:// nem www. Um subdomínio (loja.exemplo.pt) é verificado à parte.",
      invalid: "Introduza um nome de domínio, por exemplo exemplo.pt",
      pills: {
        pending: "Pendente",
        verified: "Verificado",
        notFound: "Não encontrado",
        lost: "Prova perdida"
      },
      captions: {
        pending: "Registo DNS por criar",
        verified: "Mostrado nas suas páginas de pagamento",
        notFound: "Ainda não encontrado",
        lost: "Selo oculto",
        lostRow: "Prova não encontrada: selo oculto"
      },
      record: "Registo DNS",
      recordCreate:
        "No fornecedor do seu domínio (Infomaniak, OVH, Cloudflare…), crie este registo e depois verifique. A sua ativação pode demorar até 48 h.",
      recordKeep: "Mantenha-o no fornecedor do seu domínio: sem ele, o selo desaparece.",
      type: "Tipo",
      name: "Nome",
      value: "Valor",
      copyName: "Copiar o nome",
      copyValue: "Copiar o valor",
      copied: "Copiado",
      verify: "Verificar",
      verifyAgain: "Verificar novamente",
      remove: "Remover o domínio",
      verifiedTitle: "Domínio verificado",
      verifiedBody:
        "As suas páginas de pagamento e a sua caixa mostram {{domain}} junto ao código QR.",
      notFoundTitle: "Registo não encontrado",
      notFoundBody:
        "Os serviços DNS ainda não encontram este registo. Verifique o nome e o valor: após a criação, conte até 48 h.",
      lostTitle: "Prova não encontrada",
      lostBody:
        "O registo DNS de {{domain}} já não é encontrado: as suas páginas de pagamento já não mostram o selo. Volte a criá-lo e depois verifique.",
      unknownTitle: "Verificação impossível de momento",
      unknownBody: "Os serviços DNS não responderam. Verifique a sua ligação e tente novamente.",
      removeTitle: "Remover o domínio?",
      removeBody:
        "As suas páginas de pagamento e a sua caixa deixarão de mostrar {{domain}}. Depois, pode apagar o registo DNS no seu fornecedor.",
      removeConfirm: "Remover",
      savedTitle: "Domínio guardado",
      removedTitle: "Domínio removido"
    },
    // "Bitcoin node" of "Network".
    node: {
      title: "Nó Bitcoin",
      description:
        "Onde os seus dispositivos e os dos seus funcionários acompanham os pagamentos onchain, e onde a sua carteira lê a blockchain.",
      mempoolTitle: "mempool.space",
      mempoolDescription: "Público, nada a instalar. Vê os endereços das suas vendas onchain.",
      ownTitle: "O meu nó",
      ownDescription: "O seu próprio mempool: mais ninguém vê os seus endereços.",
      mempoolCaption: "Predefinido",
      urlLabel: "Endereço do seu mempool",
      urlHint: "O endereço da sua página no navegador, por exemplo no seu Umbrel ou Start9",
      errors: {
        empty: "Introduza o endereço do seu mempool",
        incomplete: "Endereço incompleto, por exemplo https://mempool.example.ch",
        insecure: "Só é aceite um endereço https://: com http://, a ligação não é cifrada",
        device: "Este endereço é este dispositivo: introduza o do seu nó"
      },
      legacyHttpTitle: "Endereço http:// já não utilizado",
      legacyHttpBody:
        "Para sua segurança, a app passou a ligar-se ao seu nó apenas por https://: com http://, alguém ligado a este Wi-Fi poderia fazer-se passar por ele e fazer parecer paga uma venda que não o está. Enquanto não introduzir um endereço https://, os seus dispositivos agem como se o nó não respondesse.",
      test: "Testar a ligação",
      results: {
        ok: {
          title: "Nó acessível e atualizado",
          body: "Último bloco: {{height}}"
        },
        unreachable: {
          title: "Nó inacessível",
          body: "Verifique o endereço e se este dispositivo está na mesma rede que o seu nó."
        },
        notMempool: {
          title: "Nenhum mempool neste endereço",
          body: "Algo responde, mas não a API do mempool. Verifique o endereço e a porta."
        },
        noAddressIndex: {
          title: "Endereços ilegíveis",
          body: "O seu mempool ainda não lê os endereços: o seu índice (electrs ou Fulcrum) falta ou ainda não está construído."
        },
        behind: {
          title: "Nó atrasado",
          body: "O seu último bloco tem {{hours}} h: ainda não está sincronizado."
        }
      },
      fallbackTitle: "Quando não responde",
      fallbackMempool: "Passar pelo mempool.space",
      fallbackMempoolDescription:
        "As suas vendas onchain continuam; o mempool.space vê então os seus endereços.",
      fallbackNone: "Só Lightning",
      fallbackNoneDescription:
        "Nada vai para o mempool.space; entretanto, o Ponto de Venda deixa de propor Bitcoin.",
      payersTitle: "Páginas de pagamento dos seus clientes",
      payersLabel: "Transmitir o meu nó às páginas dos pagadores",
      payersCaption:
        "O navegador dos seus clientes também acompanha o pagamento no seu nó, com a mesma alternativa. O seu endereço passa a constar das suas ligações de pagamento, e recebe o endereço IP dos seus clientes.",
      payersHttpsOnly:
        "Só para um nó acessível pela Internet, em https:// com um nome de domínio: o navegador dos seus clientes não chega à sua rede local.",
      publicNotePayers:
        "A hora de envio de um pagamento, que fixa a sua cotação, fica no mempool.space: a mesma para si e para os seus clientes.",
      publicNote:
        "A página de pagamento dos seus clientes e a hora de envio de um pagamento, que fixa a sua cotação, ficam no mempool.space: a mesma para si e para os seus clientes.",
      savedTitle: "Nó Bitcoin guardado",
      savedOwn: "Os seus dispositivos leem a blockchain no seu nó",
      savedMempool: "Os seus dispositivos leem a blockchain no mempool.space",
      confirmTitle: "Guardar este nó?",
      confirmBody:
        "Não responde corretamente a partir deste dispositivo. A partir da rede do seu comércio, talvez responda.",
      confirmAction: "Guardar mesmo assim"
    },
    // "Look up scanned products" of "Network".
    productLookup: {
      section: "Catálogo",
      title: "Pesquisar os produtos digitalizados",
      caption:
        "No Open Food Facts, que recebe o código de barras e o endereço IP do dispositivo. Desativado: introduz o nome e a foto.",
      savedTitle: "Pesquisa de produtos guardada",
      savedOn: "O nome e a foto de um produto digitalizado vêm do Open Food Facts",
      savedOff: "O nome e a foto de um produto digitalizado são introduzidos à mão"
    },
    save: "Guardar",
    close: "Fechar",
    logout: "Terminar sessão",
    logoutTitle: "Terminar sessão neste dispositivo?",
    logoutBody:
      "Os seus dados e os seus fundos continuam na sua conta: a sua passkey volta a ligá-lo. Só as escolhas feitas neste dispositivo voltam ao valor predefinido: a barra de navegação, «$t(wallet.discreet)» na $t(navigation.destinations.wallet), «$t(settings.amountUnit.title)», «$t(settings.theme.title)», «$t(pos.mode.amount)» ou «$t(pos.mode.articles)» no $t(pos.title) e a biometria para desbloquear a app.",
    logoutBodyWeb:
      "Os seus dados e os seus fundos continuam na sua conta: a sua passkey volta a ligá-lo. Só as escolhas feitas neste dispositivo voltam ao valor predefinido: a barra de navegação, «$t(wallet.discreet)» na $t(navigation.destinations.wallet), «$t(settings.amountUnit.title)», «$t(settings.theme.title)» e «$t(pos.mode.amount)» ou «$t(pos.mode.articles)» no $t(pos.title).",
    logoutBodyCard:
      "Os seus dados e os seus fundos continuam na sua conta: a sua passkey volta a ligá-lo. Só as escolhas «$t(settings.amountUnit.title)» e «$t(settings.theme.title)» feitas neste dispositivo voltam ao valor predefinido.",
    logoutConfirm: "Terminar sessão",
    promotion: {
      title: "Promover gratuitamente o meu negócio",
      description: "Grátis. Escolha onde dar a conhecer o seu negócio.",
      sattle: {
        title: "Promoção gratuita sattle.me",
        caption: "Anunciamo-lo nas nossas redes e no nosso site",
        group: "Para o anúncio sattle.me"
      },
      btcMap: {
        title: "BTC Map",
        caption: "O mapa mundial dos negócios bitcoin, independente da sattle.me",
        open: "Abrir o BTC Map",
        andOpen: "e abrir o BTC Map",
        blockedTitle: "O BTC Map não abriu",
        blockedBody: "O seu navegador bloqueou o novo separador",
        retry: "Abrir"
      },
      name: "Nome do negócio",
      links: "Pelo menos um link",
      website: "Site",
      x: "Conta X",
      instagram: "Conta Instagram",
      sender:
        "Envie-o a partir do endereço de email do negócio (ex. contacto@{{domain}}): é a nossa prova.",
      exampleDomain: "o-seu-negocio.pt",
      consent: "Ao enviá-lo, aceita que a sattle.me publique estas informações.",
      manage: "Para alterar ou retirar a sua inscrição: {{email}}.",
      prepare: "Preparar o meu email",
      chooseOne: "Escolha pelo menos uma opção",
      copy: "Copiar o texto do email",
      readyTitle: "Email pronto",
      readyBody: "Envie-o a partir do endereço de email do seu negócio para concluir",
      readyBodyWeb:
        "Envie-o para {{email}} a partir do endereço de email do seu negócio para concluir",
      readyBodyBtcMap:
        "Envie-o a partir do endereço de email do seu negócio e depois coloque o seu negócio no BTC Map",
      readyBodyBtcMapWeb:
        "Envie-o para {{email}} a partir do endereço de email do seu negócio e depois coloque o seu negócio no BTC Map",
      noMailTitle: "Nenhuma app de email abriu",
      noMailBody: "Copie o texto do email e envie-o para {{email}}",
      copiedTitle: "Texto do email copiado",
      copiedBody: "Envie-o para {{email}} a partir do endereço de email do seu negócio",
      copyFailed: "Texto do email não copiado",
      errors: {
        nameMissing: "Indique o nome do negócio",
        tooLong: "Demasiado longo: {{max}} caracteres no máximo",
        websiteInvalid: "Introduza o endereço de um site, por exemplo o-seu-negocio.pt",
        xInvalid: "Introduza uma conta X, por exemplo @oseunegocio",
        instagramInvalid: "Introduza uma conta Instagram, por exemplo @oseunegocio"
      },
      mail: {
        to: "Para: {{email}}",
        subject: "Assunto: {{subject}}",
        greeting: "Olá,",
        consent:
          "Represento este negócio e aceito que a sattle.me publique as informações abaixo, bem como o logótipo ou a foto em anexo, nas suas redes sociais (X, LinkedIn, Instagram) e em sattle.me, para anunciar que aceita bitcoin.",
        name: "Negócio: {{value}}",
        website: "Site: {{value}}",
        x: "X: @{{value}}",
        instagram: "Instagram: @{{value}}",
        attach: "Se o desejar, anexo um logótipo ou uma foto do meu negócio.",
        sender: "Este email deve ser enviado a partir do endereço de email do negócio."
      }
    },
    support: {
      group: "Ajuda",
      section: "Apoio",
      description:
        "Uma pergunta, um problema: escreva-nos. O registo da app ajuda-nos a perceber o que aconteceu.",
      contact: "Contactar o apoio",
      attach: "Anexar o registo da app",
      attachCaption: "Eventos técnicos, sem montantes nem endereços",
      reports: "Enviar relatórios de falhas",
      reportsKinds: "Falhas e lentidão",
      reportsCaption: "Nenhum montante nem endereço de pagamento",
      reportsSaveFailed: "Esta escolha não foi guardada neste dispositivo. Tente novamente.",
      subject: "Apoio sattle.me",
      body: "Olá,\n\nA sua pergunta ou o seu problema:\n\n\n",
      downloaded: "O registo da app acabou de ser transferido ({{file}}): anexe-o a esta mensagem.",
      attachDownloaded: "Anexe o registo transferido ({{file}})",
      notAttached: "Registo não anexado ao email",
      deposited: "O registo da app é enviado cifrado ao suporte, com a referência abaixo.",
      notDeposited: "Registo não enviado",
      noMailTitle: "Nenhuma app de Mail neste dispositivo",
      addressCopied: "Endereço do apoio copiado: {{email}}",
      writeTo: "Escreva-nos para {{email}}",
      shareTitle: "Registo da app",
      shareFailed: "Registo não partilhado",
      failedTitle: "Email não aberto"
    },
    delete: {
      section: "Eliminar a conta",
      description:
        "Apaga a conta dos relays Nostr e deste dispositivo, e abdica do seu endereço lightning. A carteira tem de estar vazia.",
      button: "Eliminar a conta",
      employeesTitle_one: "Tem {{count}} funcionário",
      employeesTitle_other: "Tem {{count}} funcionários",
      employeesBody_one:
        "Será retirado do negócio: o seu dispositivo deixará de cobrar para ele e esquecê-lo-á na próxima ligação.",
      employeesBody_other:
        "Serão retirados do negócio: os seus dispositivos deixarão de cobrar para ele e esquecê-lo-ão na próxima ligação.",
      integrationsTitle_one: "Tem {{count}} integração",
      integrationsTitle_other: "Tem {{count}} integrações",
      integrationsBody_one:
        "Será retirada: o seu servidor deixará de poder criar faturas para o negócio.",
      integrationsBody_other:
        "Serão retiradas: os seus servidores deixarão de poder criar faturas para o negócio.",
      assistantsTitle_one: "Tem {{count}} assistente de IA",
      assistantsTitle_other: "Tem {{count}} assistentes de IA",
      assistantsBody_one: "Será retirado: deixará de poder fazer faturas para o negócio.",
      assistantsBody_other: "Serão retirados: deixarão de poder fazer faturas para o negócio.",
      removeAndContinue: "Retirar e continuar",
      confirmTitle: "Eliminar a conta?",
      confirmBody:
        "As definições, a equipa, os artigos e as vendas registadas são apagados dos relays Nostr e deste dispositivo, e abdica-se do endereço lightning. É definitivo. A carteira, vazia, continua acessível com a sua passkey.",
      confirm: "Eliminar definitivamente",
      progressTitle: "A eliminar a conta",
      progressHint: "Mantenha a app aberta até ao fim.",
      steps: {
        wallet: "A verificar a carteira",
        team: "A retirar a equipa",
        reading: "A procurar dados nos relays ({{done}}/{{total}})",
        deleting: "A apagar nos relays ({{done}}/{{total}})",
        checking: "A verificar o apagamento ({{done}}/{{total}})",
        device: "A apagar este dispositivo"
      },
      deleted: "A sua conta foi eliminada",
      deletedElsewhere:
        "A conta de {{business}} foi eliminada a partir de outro dispositivo: este dispositivo esqueceu-a.",
      alreadyRemoved: "O endereço lightning e a equipa já foram retirados.",
      card: {
        description:
          "Apaga a conta dos relays Nostr e deste dispositivo, e abandona os endereços Lightning dos seus cartões. Os cartões têm de estar vazios.",
        confirmBody:
          "As definições, os cartões e os seus pagamentos registados são apagados dos relays Nostr e deste dispositivo, e os endereços Lightning dos cartões são abandonados. É definitivo.",
        stepCards: "Verificação dos cartões",
        alreadyRemoved: "Os endereços Lightning dos cartões já foram abandonados.",
        cardWallets:
          "A carteira de um dos seus cartões, ou de um cartão eliminado, não está vazia, ou ainda estão a chegar sats. Envie o seu saldo para outro lado a partir de « Cartões » e tente novamente.",
        walletFailed:
          "Não foi possível verificar a carteira de um cartão. Verifique a sua ligação à internet e tente novamente.",
        begun:
          "A eliminação não terminou: os endereços Lightning dos cartões já foram abandonados, nada foi apagado neste dispositivo. Verifique a sua ligação à internet e tente novamente."
      },
      failedTitle: "Conta não eliminada",
      errors: {
        balance:
          "A carteira ainda contém {{sats}} sats. Envie-os para outro lado e tente novamente.",
        pendingPayments:
          "Está em curso um pagamento da carteira. Tente novamente quando estiver concluído.",
        unclaimedDeposits:
          "Um depósito onchain ainda não foi creditado na carteira. Tente novamente quando estiver.",
        cardWallets:
          "A carteira de um dos seus cartões, ou de um cartão eliminado, não está vazia, ou ainda lhe estão a chegar sats. Levante o seu saldo para o seu saldo principal em « Cartões » e tente novamente.",
        newerApp:
          "Uma versão mais recente da aplicação registou um cartão desta conta. Atualize a aplicação e tente novamente.",
        salesInProgress:
          "Algumas faturas do negócio ainda não são definitivas. Tente novamente quando a versão final for publicada (até 3 h após o fim de uma fatura não paga).",
        walletFailed:
          "Não foi possível verificar a carteira. Verifique a ligação à internet e tente novamente.",
        unreachable:
          "Os relays Nostr não responderam. Verifique a ligação à internet e tente novamente.",
        notDeleted:
          "Os relays Nostr não confirmaram o apagamento. Nada foi apagado neste dispositivo: tente novamente.",
        begun:
          "A eliminação não está concluída: o endereço lightning e a equipa já foram retirados, nada foi apagado neste dispositivo. Verifique a ligação à internet e tente novamente.",
        unfinished:
          "A eliminação começou mas não está concluída: os outros dispositivos da conta podem já tê-la esquecido. Verifique a ligação à internet e tente novamente para a concluir.",
        deviceNotWiped:
          "A conta foi apagada dos relays, mas não tudo o que a app guardava neste dispositivo."
      }
    },
    yourProfile: "O seu perfil",
    nameLocked: "Nome definido pelo seu empregador",
    addPhoto: "Adicionar uma foto",
    changePhoto: "Alterar a foto",
    removePhoto: "Remover",
    relaysLocked: "Definidos pelo seu empregador",
    leave: "Sair do comércio",
    leaveTitle: "Sair de {{business}}?",
    leaveBody:
      "Este dispositivo deixará de cobrar para este comércio. Para voltar, será necessário um novo convite.",
    back: "Voltar",
    splitSavedTitle: "Repartição guardada",
    splitSavedBank: "IBAN verificado · {{percent}} em {{currency}}",
    splitSavedBitcoin: "Tudo em bitcoin",
    relaysSavedTitle: "Relays guardados",
    relaysSavedBody: "Os dispositivos do comércio seguem-nos a partir da próxima ligação.",
    nameSavedTitle: "Nome guardado",
    passkeyRenameTitle: "Mudar também o nome da sua passkey?",
    passkeyRenameBody:
      "O seu gestor de palavras-passe também pode dar este nome à sua passkey: «{{name}}». Confirme com a sua passkey, só desta vez.",
    passkeyRenameConfirm: "Confirmar com a minha passkey",
    passkeyRenameLater: "Mais tarde",
    passkeyRenameSentTitle: "Novo nome enviado",
    passkeyRenameSentBody:
      "O seu gestor de palavras-passe muda o nome da sua passkey, se o permitir.",
    passkeyRenameUnsupportedTitle:
      "O seu gestor de palavras-passe não consegue mudar o nome da passkey",
    passkeyRenameFailedTitle: "Não foi possível mudar o nome da passkey",
    passkeyRenameFailedBody:
      "O nome do comércio está guardado. Tente novamente na próxima mudança de nome.",
    currencySavedTitle: "Moeda de referência guardada",
    onchainSavedTitle: "Pagamentos onchain guardados",
    onchainSavedOn: "Aceites no ponto de venda, além do Lightning",
    onchainSavedOff: "Apenas Lightning no ponto de venda",
    vatRate: "IVA predefinido",
    vatRateDescription: "A taxa de IVA das novas linhas de fatura, alterável linha a linha.",
    vatRateField: "Taxa de IVA (%)",
    vatRateHint: "Deixe vazio para a taxa normal: {{rate}}",
    vatStandard: "{{rate}} (taxa normal)",
    vatSavedTitle: "IVA predefinido guardado",
    vatInvalid: "Introduza uma taxa entre 0 e 100 %",
    tolerance: "Tolerância de pagamento insuficiente",
    toleranceDescription:
      "Um pagamento onchain a que falte no máximo esta percentagem do montante conta como pago. Se faltar mais, o cliente tem de pagar todo o resto. Aplicada às suas vendas, faturas e links de pagamento, incluindo os dos seus funcionários, integrações e assistentes de IA. Nunca mostrada aos seus clientes.",
    toleranceField: "Tolerância (%)",
    toleranceHint: "De 0 a 10 %, à décima. Vazio ou 0: nenhuma.",
    toleranceNone: "Nenhuma",
    toleranceSavedTitle: "Tolerância guardada",
    toleranceSaved: "{{rate}} para as próximas vendas e faturas",
    toleranceSavedNone: "Nenhuma: é pedido o montante completo",
    toleranceInvalid: "Introduza uma percentagem entre 0 e 10, à décima",
    avatarSavedTitle: "Avatar guardado",
    address: {
      title: "Morada do comércio",
      description: "Aparece sob o nome do comércio nas suas faturas.",
      street: "Rua e número",
      postalCode: "Código postal",
      city: "Localidade",
      country: "País",
      savedTitle: "Morada guardada"
    },
    numbers: {
      title: "Números do comércio",
      description:
        "Aparecem nas suas faturas, sob a morada do comércio. O seu nome segue o país do comércio.",
      savedTitle: "Número guardado"
    },
    photoSavedTitle: "Foto guardada",
    photoRemovedTitle: "Foto removida",
    saveFailedTitle: "Erro ao guardar",
    failedTitle: "Definição não guardada",
    errors: {
      unpublished:
        "Poucos relays confirmaram a alteração, que foi anulada. Verifique a ligação e tente novamente.",
      relays:
        "Os relays da sua conta não confirmaram o registo. Tente novamente dentro de momentos; se continuar, verifique-os em $t(navigation.destinations.settings) › $t(settings.groups.network).",
      newerBackup:
        "Uma versão mais recente da app guardou esta conta, pelo que a alteração foi anulada. Atualize a app e tente novamente.",
      noAccount: "Desbloqueie a app com a sua passkey e tente novamente.",
      invalid: "Verifique o valor introduzido e tente novamente.",
      unreachable: "Responderam poucos relays. Verifique a ligação e tente novamente.",
      saveFailed: "Não foi possível guardar a definição neste dispositivo. Tente novamente.",
      denied: "Permita o acesso às suas fotos nas definições do dispositivo e tente novamente.",
      unreadable: "Esta imagem não pode ser usada. Escolha outra.",
      logoutFailed: "Não foi possível terminar a sessão. Tente novamente.",
      leaveFailed: "Este dispositivo não conseguiu sair do comércio. Tente novamente.",
      leaveUnreachable:
        "Não foi possível avisar o comércio da sua saída. Verifique a sua ligação à internet e tente novamente.",
      salesInProgress:
        "Algumas faturas do comércio ainda não são definitivas. Tente novamente quando a sua versão final for publicada (até 3 horas após o fim de uma fatura não paga).",
      integrationsPending:
        "Uma integração tem um pagamento em curso (um pedido de pagamento aberto ou um pagamento Bitcoin em confirmação). Tente novamente quando estiver concluído."
    },
    splitLead: "A app vende esta parte do que recebe quando a desbloqueia.",
    ibanRefused: "Verifique os dígitos do IBAN"
  },
  relays: {
    title: "Relays Nostr",
    lead: "Servidores Nostr aos quais a app se liga, em todos os dispositivos do comércio.",
    integrationsNotice:
      "As integrações desta conta seguem no máximo {{moves}} alterações de relays desde a sua criação. Para além disso, o seu servidor deixa de as encontrar: crie-as de novo e dê as novas chaves aos seus integradores.",
    add: "Adicionar um relay",
    addLead: "Introduza o endereço do relay.",
    address: "Endereço do relay",
    placeholder: "relay.exemplo.ch",
    addConfirm: "Adicionar o relay",
    addShort: "Adicionar",
    removeLabel: "Remover {{relay}}",
    keepOne: "Mantenha pelo menos um relay.",
    tooMany: "No máximo dez relays: remova um para adicionar outro.",
    removeUnreachable: "Remova o relay a vermelho para guardar.",
    restrictedRelay:
      "« Leitura recusada »: este relay só deixa ler os dados a quem os escreveu. As suas caixas, os seus funcionários e os seus clientes não os poderiam ler: escolha outro.",
    localNetworkBlocked:
      "O navegador bloqueia o acesso deste site à rede local: permita « Rede local » nas definições do site (ícone à esquerda do endereço) e volte a testar.",
    localNetworkNotAllowed:
      "O acesso à rede local ainda não está permitido para este site: volte a testar e permita-o quando o navegador o pedir. Se não pedir nada, este dispositivo não chega ao relay: verifique se está na mesma rede ou no Tailscale.",
    test: "Testar a ligação",
    status: {
      reachable: "Ligado",
      untested: "Não testado",
      testing: "A testar",
      unreachable: "Inacessível",
      restricted: "Leitura recusada",
      readonly: "Não guarda"
    },
    statusLabel: "{{relay}}, {{status}}",
    statusDetail: "{{status}} · {{detail}}",
    noAnswer: "sem resposta em {{duration}}",
    milliseconds: "{{value}}\u00a0ms",
    seconds: "{{value}}\u00a0s",
    check: {
      read: "Leitura",
      write: "Escrita",
      refused: "recusada",
      readRefused: "recusada",
      over: ">\u00a0{{duration}}"
    },
    readonly: {
      title_one: "{{count}} relay não guarda",
      title_other: "{{count}} relays não guardam",
      body_one: "Responde, mas não guarda os seus dados. Remova-o ou substitua-o.",
      body_other: "Respondem, mas não guardam os seus dados. Remova-os ou substitua-os."
    },
    errors: {
      incomplete: "Introduza um endereço completo",
      duplicate: "Introduza um relay que não esteja na lista",
      local: "Introduza o endereço de um relay público: localhost é este dispositivo"
    },
    advanced: "Definições avançadas",
    advancedLead:
      "Relays Nostr onde este dispositivo procura a sua conta e cria as novas. Depois de iniciar sessão, são usados os da sua conta.",
    // "Sign-up" of "Advanced settings".
    countryDetection: {
      section: "Registo",
      title: "Detetar o meu país com country.is",
      caption:
        "Só se o fuso horário não bastar. O country.is recebe então o endereço IP deste dispositivo. Desativado: o país vem das definições do dispositivo.",
      saveFailed: "Não foi possível guardar esta escolha neste dispositivo. Tente novamente."
    }
  },
  pending: {
    title: "Brevemente",
    description: "Este ecrã ainda não foi concebido."
  },
  merchantSettings: {
    businessNameWord: "Comerciante",
    saveFailed: "Não foi possível guardar as suas definições neste dispositivo. Tente novamente."
  },
  /** "New invoice". */
  invoices: {
    newInvoice: "Nova fatura",
    // "Wallet"'s button on a phone, beside "Sell" in half the width: one word, its "+" icon tells
    // "new".
    newInvoiceShort: "Fatura",
    // "Wallet"'s warning about an assistant (assistant-alerts.ts): "Remove the assistant" or "This
    // is expected" only.
    assistantAlert: {
      jumpTitle: "{{name}} saltou números de fatura",
      jumpBody:
        "As suas faturas vão até ao n.º {{from}}, mas o seu contador indica o n.º {{to}}: os números intermédios foram tomados sem fatura. Se não houver explicação, retire este assistente.",
      jumpBodyNone:
        "Não fez nenhuma fatura em {{year}}, mas o seu contador indica o n.º {{to}}: estes números foram tomados sem fatura. Se não houver explicação, retire este assistente.",
      blockedTitle: "{{name}} bloqueia a numeração",
      blockedBody:
        "O seu contador de números tem um formato que esta versão da app não consegue ler: nenhuma fatura pode receber número. Atualize a app; se já estiver atualizada, retire este assistente.",
      burstTitle: "{{name}} fez muitíssimas faturas",
      burstBody:
        "{{invoices}} faturas em 24 horas. Se não as pediu, retire este assistente: as suas faturas continuam na sua carteira.",
      remove: "Retirar o assistente",
      normal: "É normal",
      removeFailedTitle: "Assistente não retirado",
      removeFailed:
        "Não foi possível retirar {{name}}. Verifique a sua ligação à internet e tente novamente a partir da lista de integrações"
    },
    title: "Nova fatura",
    back: "Voltar",
    saveDraft: "Guardar como rascunho",
    draftSaved: "Fatura guardada como rascunho",
    draftSavedBody: "Encontre-a em «A acompanhar»",
    linkNote: "Fatura {{number}}",
    recipient: {
      title: "A quem se destina a fatura?",
      addAddress: "Adicionar um endereço",
      name: "Denominação social",
      street: "Rua e número",
      postalCode: "Código postal",
      city: "Localidade",
      country: "País"
    },
    preview: {
      title: "Pré-visualização do PDF",
      invoice: "Fatura",
      date: "Data",
      due: "Vencimento"
    },
    lines: {
      title: "O que está a faturar?",
      empty: "Nenhum artigo nesta fatura",
      emptyLead: "Adicione o que vende: um artigo do seu catálogo ou uma linha escrita à mão.",
      add: "Adicionar um artigo",
      name: "Descrição",
      quantity: "Quantidade",
      quantityShort: "Qtd.",
      unitPrice: "Preço unitário",
      unitPriceShort: "Preço unit.",
      vatRate: "Taxa de IVA",
      vat: "IVA",
      amount: "Montante",
      remove: "Remover",
      removeLine: "Remover a linha",
      expand: "Alterar a linha",
      summary: "{{quantity}} · IVA {{rate}}",
      net: "Subtotal sem IVA",
      vatOn: "IVA {{rate}} sobre {{base}}",
      total: "Total",
      quantityInvalid: "Introduza uma quantidade",
      priceInvalid: "Introduza um preço",
      vatInvalid: "Introduza uma taxa entre 0 e 100 %",
      tooLarge: "O total excede o montante máximo de uma fatura",
      incomplete: "A completar",
      save: "Guardar nos meus artigos",
      saved: "Guardado nos meus artigos"
    },
    picker: {
      title: "Adicionar um artigo",
      close: "Fechar",
      manual: "Introduzir um artigo",
      manualDescription: "Descrição, quantidade e preço livres",
      catalog: "Os meus artigos",
      loading: "A ler os seus artigos…",
      failed:
        "Não foi possível ler os seus artigos. Verifique a ligação à internet e tente novamente.",
      retry: "Tentar novamente",
      empty: "Ainda não há artigos. Adicione-os em «Artigos».",
      convertFailed: "Não foi possível converter o preço. Tente novamente dentro de instantes"
    },
    sameName: {
      title: "Já existe um artigo com este nome",
      close: "Fechar",
      lead: "Atualize-o com o preço desta linha ou crie um segundo artigo com o mesmo nome.",
      otherCurrency:
        "Este artigo é vendido em {{currency}}: o seu preço não pode receber um montante em {{invoice}}. Crie um segundo artigo com o mesmo nome.",
      otherDigits:
        "O preço deste artigo em {{currency}} tem outras casas decimais do que esta fatura: não pode receber o preço desta linha. Crie um segundo artigo com o mesmo nome.",
      newPrice: "Preço da linha: {{price}}",
      update: "Atualizar o artigo",
      duplicate: "Criar um duplicado"
    },
    due: {
      title: "Pagável até <accent>{{date}}</accent>",
      lead: "O link de pagamento fica aberto até ao vencimento.",
      label: "Data de vencimento",
      previousMonth: "Mês anterior",
      nextMonth: "Mês seguinte",
      close: "Fechar"
    },
    terms: {
      title: "Para terminar, as menções administrativas",
      conditions: "Condições de pagamento",
      legal: "Menções legais",
      addRedirect: "Adicionar um URL de redirecionamento",
      redirect: "URL de redirecionamento",
      redirectInvalid: "Introduza um endereço que comece por https://",
      redirectHint:
        "Depois de a fatura ser paga, o seu cliente poderá voltar ao seu site (página de agradecimento, acompanhamento da encomenda…) com um simples clique."
    },
    review: {
      title: "Verificar a fatura",
      client: "Cliente",
      articles: "Artigos",
      due: "Vencimento",
      notices: "Menções administrativas",
      noNotices: "Nenhuma menção",
      editRecipient: "Alterar o destinatário",
      editLines: "Alterar os artigos",
      editDue: "Alterar o vencimento",
      editNotices: "Alterar as menções administrativas",
      create: "Criar a fatura"
    },
    sent: {
      title: "Fatura {{number}} criada",
      lead: "Envie-a ao seu cliente. O link de pagamento fica aberto até {{date}}.",
      mail: "Enviar por e-mail",
      copy: "Copiar o link",
      copied: "Link copiado",
      share: "Partilhar",
      pdf: "Transferir o PDF",
      newInvoice: "Nova fatura",
      view: "Ver a fatura",
      close: "Fechar"
    },
    mail: {
      subject: "Fatura {{number}} · {{business}}",
      body: "Olá,\n\nEncontra abaixo a fatura {{number}} de {{business}}, no montante de {{amount}}, pagável até {{date}}.\n\nPara a pagar em bitcoin: {{url}}\n\nCom os melhores cumprimentos\n{{business}}",
      bodyCard:
        "Olá,\n\nEncontra abaixo a fatura {{number}} de {{business}}, no montante de {{amount}}, pagável até {{date}}.\n\nPara a pagar em bitcoin ou com cartão bancário: {{url}}\n\nCom os melhores cumprimentos\n{{business}}"
    },
    pdf: {
      invoice: "Fatura",
      date: "Data",
      due: "Vencimento",
      reference: "A sua referência",
      billedTo: "Faturado a",
      pay: "Pagar em bitcoin",
      payHint: "Leia o código QR ou abra o link.",
      title: "Fatura {{number}}",
      payCard: "Pagar em bitcoin ou com cartão bancário"
    },
    detail: {
      totalDue: "Total em dívida",
      paid: "Montante pago",
      due: "Vencimento",
      paidOn: "Paga a",
      rest: "Falta pagar",
      createdBy: "Criada por si",
      recipient: "Destinatário",
      conditions: "Condições e menções",
      followUp: "Histórico",
      created: "Criada",
      sent: "Enviada",
      paidEvent: "Paga",
      more: "Mais ações",
      remind: "Lembrar por e-mail",
      copyLink: "Copiar o link de pagamento",
      duplicate: "Duplicar",
      pdf: "Transferir o PDF",
      cancel: "Anular a fatura",
      title: "Fatura {{number}}",
      breadcrumb: "fatura {{number}}",
      notFound: "Esta fatura não foi encontrada. Pode ter sido eliminada noutro dispositivo.",
      reading: "A carregar a fatura…",
      readFailed:
        "Não foi possível ler a fatura. Verifique a ligação à internet e tente novamente.",
      cancelDialog: {
        title: "Anular a fatura {{number}}?",
        body: "O link de pagamento deixará de propor o pagamento. Um pagamento já recebido fica na sua carteira.",
        confirm: "Anular a fatura",
        keep: "Manter a fatura"
      },
      canceled: "Fatura anulada",
      cancelReceived: "Esta fatura já recebeu um pagamento: já não pode ser anulada",
      cancelFailed:
        "Não foi possível anular a fatura. Verifique a ligação à internet e tente novamente",
      cancelRelays:
        "Os relays da sua conta não confirmaram a anulação. Tente novamente dentro de momentos; se continuar, verifique-os em $t(navigation.destinations.settings) › $t(settings.groups.network)",
      cancelLinkRelays:
        "Os relays em que esta fatura foi enviada não confirmaram a anulação. Tente novamente dentro de momentos",
      paidByCardOn: "Paga com cartão em",
      cardValidating: "Pagamento com cartão em validação. Não tem de fazer nada."
    },
    draftDetail: {
      edit: "Alterar o rascunho",
      remove: "Eliminar o rascunho",
      removed: "Rascunho eliminado",
      removeDialog: {
        title: "Eliminar o rascunho {{number}}?",
        body: "Desaparece de todos os seus dispositivos. O seu número não é reatribuído.",
        confirm: "Eliminar o rascunho",
        keep: "Manter o rascunho"
      }
    },
    errors: {
      noAccount: "Desbloqueie a aplicação e tente novamente",
      invalid: "Complete a fatura e tente novamente",
      number:
        "Não foi possível atribuir o número da fatura. Verifique a ligação à internet e tente novamente",
      noWebApp: "Os links de pagamento ainda não estão disponíveis nesta versão da aplicação",
      noAddress:
        "Acima de {{max}} sats (o limite Lightning menos uma margem de {{margin}}), uma fatura precisa de um endereço onchain, e nenhum endereço Bitcoin está pronto. Tente novamente dentro de instantes",
      unverified:
        "Não foi possível verificar o limite Lightning da fatura. Verifique a ligação à internet e tente novamente",
      unreachable:
        "Não foi possível guardar a fatura. Verifique a ligação à internet e tente novamente",
      relays:
        "Os relays da sua conta não confirmaram o registo. Tente novamente dentro de momentos; se continuar, verifique-os em $t(navigation.destinations.settings) › $t(settings.groups.network)",
      mailFailed:
        "Não foi possível abrir nenhuma aplicação de e-mail. Copie antes o link de pagamento",
      pdfFailed: "Não foi possível criar o PDF. Tente novamente",
      copyFailed: "Não foi possível copiar o link"
    }
  },
  documentLanguage: {
    title: {
      mail: "Idioma do e-mail",
      pdf: "Idioma do PDF",
      export: "Idioma da exportação",
      poster: "Idioma do cartaz"
    },
    change: {
      mail: "Idioma do e-mail: {{language}}. Alterar",
      pdf: "Idioma do PDF: {{language}}. Alterar",
      export: "Idioma da exportação: {{language}}. Alterar",
      poster: "Idioma do cartaz: {{language}}. Alterar"
    },
    yours: "O seu idioma"
  },
  currencies: {
    AUD: "dólares australianos",
    CAD: "dólares canadianos",
    CHF: "francos suíços",
    CZK: "coroas checas",
    DKK: "coroas dinamarquesas",
    EUR: "euros",
    GBP: "libras esterlinas",
    HKD: "dólares de Hong Kong",
    HUF: "forints húngaros",
    JPY: "ienes japoneses",
    MXN: "pesos mexicanos",
    NOK: "coroas norueguesas",
    NZD: "dólares neozelandeses",
    PLN: "zlótis polacos",
    SEK: "coroas suecas",
    SGD: "dólares de Singapura",
    USD: "dólares americanos",
    ZAR: "rands sul-africanos"
  },
  currencyNames: {
    AUD: "Dólares australianos",
    CAD: "Dólares canadianos",
    CHF: "Francos suíços",
    CZK: "Coroas checas",
    DKK: "Coroas dinamarquesas",
    EUR: "Euros",
    GBP: "Libras esterlinas",
    HKD: "Dólares de Hong Kong",
    HUF: "Forints húngaros",
    JPY: "Ienes japoneses",
    MXN: "Pesos mexicanos",
    NOK: "Coroas norueguesas",
    NZD: "Dólares neozelandeses",
    OMR: "Riais omanenses",
    PLN: "Zlótis polacos",
    RSD: "Dinares sérvios",
    SEK: "Coroas suecas",
    SGD: "Dólares de Singapura",
    USD: "Dólares americanos",
    XPF: "Francos CFP",
    ZAR: "Rands sul-africanos"
  },
  businessNumbers: {
    company: {
      CH: "Número UID",
      FR: "Número SIRET",
      DE: "Número fiscal (Steuernummer)",
      IT: "Código fiscal (codice fiscale)",
      ES: "NIF",
      PT: "NIF",
      FI: "Identificador da empresa (Y-tunnus)",
      other: "Número da empresa"
    },
    vat: {
      CH: "Número de IVA",
      EU: "Número de IVA intracomunitário",
      other: "Número de IVA"
    }
  },
  bankCard: {
    pos: {
      button: "Visa / Mastercard",
      buttonFrance: "CB / Visa / Mastercard",
      hint: "O cliente aproxima o cartão, o telemóvel ou o relógio",
      tapToPay: "Tap to Pay",
      tapToPayLabel: "Tap to Pay no iPhone",
      preparing: "A preparar o leitor de cartões…",
      preparingIos: "A preparar o Tap to Pay no iPhone…",
      declinedTitle: "Cartão recusado",
      declined: "O banco do cartão recusou o pagamento.",
      declinedNext: "Experimente outro cartão.",
      failedTitle: "Não é possível pagar com cartão",
      timedOutTitle: "Tempo de leitura esgotado",
      notOfferedTitle: "Cartão bancário não aceite",
      notOffered: {
        sats: "Uma venda em sats ou em BTC não se paga com cartão bancário.",
        currency: "Com cartão bancário, só as vendas em {{currency}}.",
        bitcoinPaid: "Uma parte já está paga em bitcoin: o resto paga-se em bitcoin.",
        amount: "Este montante não se paga com cartão bancário."
      },
      unresolved:
        "A resposta do pagamento com cartão não chegou. Verifique na Stripe antes de cobrar de outra forma.",
      unresolvedReference: "Referência Stripe: {{id}}",
      checked: "Verificado na Stripe",
      forgetTitle: "Esquecer este pagamento com cartão?",
      forgetBody:
        "Faça-o só depois de o verificar na Stripe. Não aparecerá no histórico, e a sua venda poderá voltar a ser paga com cartão.",
      forgetConfirm: "Esquecer o pagamento",
      blockedTitle: "Verificar na Stripe",
      blocked: "Um pagamento com cartão anterior ainda aguarda a resposta da Stripe.",
      blockedNext:
        "Verifique-o na Stripe antes de cobrar outro cartão; esta venda pode ser paga em bitcoin.",
      receipt: "Enviar um recibo",
      paidPill: "Pago com cartão",
      paidLine: "{{card}} · {{time}}",
      testPaid: "Modo de teste: pagamento simulado, sem dinheiro real, fora do histórico.",
      appleTermsTitle: "Tap to Pay ainda não ativado",
      leftRefusedTitle: "Pagamento com cartão não efetuado",
      notEnabledTitle: "O Tap to Pay no iPhone ainda não está ativado",
      notEnabled: {
        owner: "Ative-o em Definições › Cobranças › Cartão bancário.",
        member:
          "O proprietário deve ativá-lo para o seu telefone, nas Definições › Cobranças › Cartão bancário.",
        next: "Esta venda pode ser paga em bitcoin."
      }
    },
    // The sign-up's last step on a phone that can take bank cards (BankCardSignUpStep.tsx).
    signUp: {
      ios: {
        lead: "Receba cartões contactless, Apple Pay e outras carteiras digitais diretamente no seu iPhone, sem terminal nem equipamento adicional.",
        activate: "Ativar o Tap to Pay no iPhone"
      },
      android: {
        title: "Receba também com cartão bancário",
        lead: "Visa, Mastercard e outros cartões, com o contactless do seu telemóvel, sem terminal nem equipamento adicional.",
        activate: "Ativar os pagamentos com cartão"
      },
      later: "Mais tarde",
      where: "Encontra-o em Definições › Cobranças › Cartão bancário."
    },
    failure: {
      unsupportedDevice:
        "A Stripe recusa este modelo de telemóvel: não tem a segurança de hardware exigida para ler cartões.",
      modifiedSystem:
        "A Stripe recusa este telemóvel: o seu sistema Android foi modificado. A Stripe exige o sistema original do fabricante.",
      securityUpdate:
        "A Stripe exige uma atualização de segurança do Android com menos de 12 meses: atualize o telemóvel.",
      appOutdated:
        "Esta versão da aplicação já não pode receber pagamentos com cartão: atualize a aplicação.",
      nfcOff: "A função sem contacto está desativada: ative-a nas definições do telemóvel.",
      location:
        "Permita e ative a localização do telemóvel: a Stripe exige-a para receber pagamentos com cartão.",
      insecure:
        "Por agora, a Stripe recusa este telemóvel: desative as opções de programador, a gravação do ecrã e as aplicações que aparecem sobre outras.",
      keyRefused: {
        owner:
          "A Stripe já não reconhece a chave. Volte a associar a Stripe em Definições › Cobranças.",
        member:
          "A Stripe já não reconhece a chave. Peça ao proprietário que volte a associar a Stripe."
      },
      permission: {
        owner: "Falta uma permissão à chave Stripe. Substitua-a em Definições › Cobranças.",
        member: "Falta uma permissão à chave Stripe. Peça ao proprietário que a substitua."
      },
      locationUnknown: {
        owner:
          "O local de cobrança já não existe na Stripe. Escolha outro em Definições › Cobranças.",
        member:
          "O local de cobrança já não existe na Stripe. Peça ao proprietário que escolha outro."
      },
      appleTerms: {
        owner: "Aceite os termos da Apple para receber pagamentos com o Tap to Pay no iPhone.",
        member: "Peça ao proprietário que abra a app no próprio iPhone e aceite os termos da Apple."
      },
      amountTooSmall: "Este montante está abaixo do mínimo da Stripe para um pagamento com cartão.",
      timedOut: "Nenhum cartão foi lido a tempo: nada foi cobrado.",
      timedOutNext: "Tente novamente.",
      accountRefused:
        "A Stripe recusa os pagamentos com cartão desta conta: verifique-a na Stripe.",
      network: "A Stripe não responde.",
      networkNext: "Verifique a ligação e tente novamente.",
      other: "Não foi possível iniciar o pagamento com cartão.",
      otherNext: "Tente novamente."
    },
    receipt: {
      amount: "Montante: {{amount}}",
      approved: "Pagamento aprovado",
      declined: "Pagamento recusado",
      card: "Cartão: {{card}}",
      application: "Aplicação: {{application}}",
      authorization: "Código de autorização: {{code}}",
      response: "Resposta: {{code}}",
      reference: "Referência Stripe: {{reference}}"
    },
    settings: {
      row: "Cartão bancário",
      rowNotLinked: "Ainda não associado · Visa, Mastercard e outros cartões, através da Stripe",
      rowReady: "Pronto · {{location}}",
      rowLinked: "Ligado · {{location}}",
      rowTest: "Modo de teste · {{location}}",
      rowUnavailable: "Indisponível nesta versão",
      rowDeviceRefused: "Indisponível neste telemóvel",
      rowWeb: "Na app do seu telemóvel",
      title: "Cartão bancário",
      heading: "Receber pagamentos com cartão neste telemóvel",
      lead: "O cliente aproxima o cartão, o telemóvel ou o relógio. O dinheiro chega à sua conta Stripe, na moeda do país dela.",
      pill: {
        notReady: "Ainda não está pronto · {{done}} de {{total}}",
        checking: "A verificar…",
        ready: "Pronto para receber pagamentos com cartão",
        test: "Modo de teste",
        toFix_one: "A corrigir · {{count}} ponto",
        toFix_other: "A corrigir · {{count}} pontos",
        unavailable: "Indisponível nesta versão",
        deviceRefused: "Indisponível neste telemóvel"
      },
      phone: "Este telemóvel",
      systemVersion: "Versão do {{system}}",
      compatibleCaption: "{{system}} {{version}}",
      compatibleCaptionNotLinked:
        "{{system}} {{version}} · A Stripe verificará este telemóvel depois de associada",
      nfc: "Sem contacto",
      nfcOn: "Ativado",
      nfcOff: "Desativado: a Stripe exige-o para ler os cartões",
      nfcAction: "Ativar",
      account: "Conta Stripe",
      key: "Chave Stripe",
      keyCaption: "Criada na Stripe, colada aqui",
      keyAction: "Associar",
      location: "Local de cobrança",
      locationLocked: "Depois da chave",
      position: "Localização do telemóvel",
      positionCaption: "Exigida pela Stripe durante a cobrança",
      positionGranted: "Permitida",
      positionDenied: "Recusada: a Stripe exige-a para cobrar",
      positionAction: "Permitir",
      reader: "Leitor sem contacto",
      readerPreparing: "A preparar…",
      readerReady: "Pronto",
      readerRetry: "Tentar novamente",
      readerRefused: "Recusado pela Stripe",
      readerLocationOff: "Localização do telemóvel desativada: a Stripe exige-a para cobrar",
      readerLocationOffIos: "Localização recusada ou desativada: a Stripe exige-a para cobrar",
      readerLocationAction: "Ativar",
      readerSettingsAction: "Definições",
      team: "Equipa",
      teamSwitch: "Também nos telemóveis dos meus funcionários",
      teamCaption: "A mesma conta Stripe, nada a configurar do lado deles",
      replaceKey: "Substituir a chave",
      changeLocation: "Mudar de local",
      disconnect: "Desligar a Stripe",
      disconnectTitle: "Desligar a Stripe?",
      disconnectBody:
        "Os seus telemóveis e os dos seus funcionários deixarão de receber pagamentos com cartão. Os pagamentos já recebidos ficam na Stripe.",
      disconnected: "Stripe desligada",
      linked: "Stripe associada",
      linkedBody: "Os seus telemóveis já recebem pagamentos com cartão.",
      link: "Associar a Stripe",
      testCallout:
        "Chave de teste: os pagamentos são simulados, sem dinheiro real, e não entram no histórico. Cole uma chave rk_live_ para cobrar.",
      deviceRefusedHint:
        "Requisitos da Stripe: <strong>Android 13 ou mais recente</strong>, sistema original, certificado pela Google e atualizado. Os seus outros telemóveis e os dos seus funcionários não são afetados.",
      canada:
        "No Canadá, um pagamento com cartão de débito (Interac) só pode ser reembolsado na presença do cliente, com o cartão dele: ainda não a partir da app.",
      education: "Descobrir o Tap to Pay no iPhone",
      educationCaption: "Como o cliente paga, explicado pela Apple",
      unavailable: {
        web: "A app web não recebe pagamentos com cartão: é preciso a função sem contacto de um telemóvel.",
        webHint: "Abra a app no seu telemóvel: a sua conta e as suas definições vêm consigo.",
        androidVersion: "A Stripe recebe pagamentos com cartão a partir do Android 13.",
        androidVersionHint:
          "Num telemóvel mais recente, a sua conta e as suas definições vêm consigo.",
        notInBuild: "Esta versão da app ainda não sabe receber pagamentos com cartão.",
        notInBuildHint: "Atualize a app: a sua conta e as suas definições mantêm-se.",
        iosNotEnabled: "Os pagamentos com cartão chegam em breve ao iPhone.",
        version: "Versão da app"
      },
      keyStep: {
        title: "Chave Stripe",
        heading: "Associar a sua conta Stripe",
        lead: "A Stripe cria uma chave que só sabe receber pagamentos para a sua conta: não vê os seus pagamentos e não retira dinheiro.",
        open: "Abrir a Stripe",
        openCaption: "Abre-se a página de criação da chave, já preenchida.",
        create: "Criar a chave",
        createCaption: "Toque em «Criar chave» e copie-a.",
        paste: "Colá-la aqui",
        pasteCaption: "Começa por rk_live_ (ou rk_test_ para experimentar).",
        field: "Chave Stripe",
        pasteAction: "Colar",
        verify: "Verificar a chave",
        empty: "Cole a chave criada na Stripe.",
        secret:
          "É uma chave secreta: pode fazer tudo na sua conta. Crie uma chave restrita a partir da ligação acima.",
        publishable:
          "É uma chave publicável: não pode receber pagamentos. Crie uma chave restrita a partir da ligação acima.",
        invalid: "Não é uma chave Stripe restrita: essa começa por rk_live_ ou rk_test_.",
        unknownKey: "A Stripe não reconhece esta chave. Verifique se foi copiada na íntegra.",
        permission:
          "Falta uma permissão a esta chave ({{permission}}). Crie-a a partir da ligação acima, já preenchida.",
        network: "A Stripe não responde. Verifique a ligação e tente novamente.",
        refused: "A Stripe recusa: {{reason}}",
        replaced: "Chave substituída",
        replacedBody:
          "Elimine agora a chave antiga na Stripe: é isso que inutiliza uma cópia guardada.",
        oldKeys: "Chaves na Stripe"
      },
      locationStep: {
        title: "Local de cobrança",
        heading: "Onde recebe os pagamentos?",
        lead: "A Stripe arquiva cada pagamento num local. O país do local define a moeda dos pagamentos.",
        list: "Na sua conta Stripe",
        none: "Ainda não há nenhum local na sua conta Stripe.",
        create: "Criar um local",
        createCaption: "Introduza o nome e a morada",
        createJapan:
          "No Japão, crie o local na Stripe (morada em kana e em kanji) e depois volte aqui.",
        continue: "Continuar",
        refused: "A Stripe recusa este local: {{reason}}"
      },
      locationForm: {
        title: "Novo local",
        subtitle: "Para a Stripe: as suas definições não mudam.",
        name: "Nome do local",
        line2: "Complemento de morada",
        state: "Estado, província ou região",
        required: "Obrigatório",
        create: "Criar o local"
      },
      removal: {
        title: "Substituir a chave Stripe?",
        body: "{{name}} já não tem acesso à app. Se tiver guardado uma cópia da chave, ainda poderá receber pagamentos para a sua conta Stripe. Uma nova chave inutiliza essa cópia.",
        later: "Mais tarde",
        replace: "Substituir a chave"
      },
      links: "Links de pagamento",
      linksSwitch: "Cartão bancário nos links de pagamento",
      linksCaption: "Links partilhados a partir da caixa e faturas",
      linksCaptionTest:
        "Chave de teste: os seus links continuam sem cartão bancário. Cole uma chave rk_live_ para o adicionar.",
      linksPermission: {
        title: "Autorização Stripe a adicionar",
        body: "A sua chave atual continua a mesma: falta-lhe uma autorização para criar os links.",
        open: "Abra as suas chaves na Stripe",
        edit: "Edite a chave «sattle.me»",
        editCaption: "Ao lado da chave, toque em ⋯ e depois em «Editar chave».",
        grant: "Payment Links: Escrita",
        grantCaption: "Escolha «Escrita» nesta linha e guarde.",
        check: "Verificar"
      },
      linksFailedTitle: "Verificação impossível",
      linksOfflineTitle: "Stripe inacessível",
      linksOffline: "Verifique a sua ligação à internet e tente novamente."
    },
    links: {
      missing: {
        unreachable: "A Stripe não respondeu",
        key: "A Stripe recusou a chave do negócio",
        amount: "Este montante não pode ser pago com cartão bancário",
        refused: "A Stripe recusou ({{detail}})"
      },
      shareTitle: "Link partilhado sem cartão bancário",
      shareBody: "{{reason}}: o cliente pode pagar em bitcoin",
      invoiceTitle: "Cartão bancário não adicionado",
      invoiceBody: "{{reason}}. O seu cliente pode pagar esta fatura em bitcoin.",
      validating: "Pagamento com cartão em validação",
      validatingMember:
        "A app do proprietário tem de o validar: peça-lhe que a abra e desbloqueie.",
      validatingLocked: "Desbloqueie a app: o pagamento é depois validado sozinho.",
      unlockToValidate: "Desbloquear para validar",
      toValidate: "Pagamento com cartão a validar",
      checking: "A verificar o pagamento com cartão…",
      twiceTitle: "Venda paga duas vezes",
      twiceBody:
        "O cliente pagou em bitcoin e com cartão bancário. Reembolse o cartão na Stripe: {{reference}}",
      twiceCardsBody:
        "O cliente pagou duas vezes com cartão bancário. Reembolse um dos dois cartões na Stripe: {{reference}}",
      newSale: "Nova venda"
    }
  },
  whatsNew: {
    title: "Novidades",
    open: "Novidades, {{build}}",
    openUnread: "Novidades, por ler, {{build}}",
    next: "Próxima versão",
    new: "Novo",
    source: "Código-fonte",
    close: "Fechar",
    empty: "As novidades de cada versão vão aparecer aqui."
  },
  featurePreviews: {
    region: "Novidades a descobrir",
    new: "Novo",
    newCount: "Novo · {{index}} de {{count}}",
    try: "Experimentar",
    next: "Seguinte",
    done: "Concluir",
    withCount_one: "{{label}}, {{count}} novidade",
    withCount_other: "{{label}}, {{count}} novidades",
    items: {
      receipts: {
        title: "Recibos",
        body: "Imprima um recibo após cada venda, com um toque ou automaticamente. A impressora escolhe-se em Definições › Impressão."
      },
      promotion: {
        title: "Dê a conhecer o seu negócio, gratuitamente",
        body: "A sattle.me anuncia-o nas suas redes e no seu site: a app prepara o email por si."
      },
      "settings-search": {
        title: "Encontre uma definição numa palavra",
        body: "Escreva uma palavra no topo das Definições para ir diretamente à definição certa."
      },
      "bank-card": {
        title: "Visa e Mastercard",
        body: "Contactless no seu telemóvel Android, com a sua própria conta Stripe."
      },
      "card-links": {
        title: "Cartão à distância",
        body: "Os seus links de pagamento e as suas faturas também se pagam com cartão, com a sua conta Stripe."
      },
      contacts: {
        title: "Contactos",
        body: "Em Enviar, escolha um destinatário guardado: só falta o montante. Endereços, LNURL e chaves públicas estendidas."
      },
      "card-bank-topup": {
        title: "Carregue um cartão a partir do seu banco",
        body: "Em «Carregar», pague por transferência ou cartão bancário com a Mt Pelerin e acompanhe a chegada dos sats ao cartão."
      },
      "phone-tap": {
        title: "Lightning sem contacto",
        body: "No Android 15 ou mais recente, o seu cliente paga aproximando o telemóvel do seu, sem ler o código."
      },
      "code-choice": {
        title: "Código à escolha",
        body: "Ao cobrar, mostre só o código Lightning ou só o Bitcoin quando a carteira do cliente não ler o código unificado."
      },
      "wallet-search": {
        title: "Pesquisa de movimentos",
        body: "Na Carteira, escreva um nome, um montante ou uma referência: a pesquisa percorre todo o histórico da conta."
      },
      poster: {
        title: "Cartaz",
        body: "Em Receber, imprima um cartaz com o seu código QR, para gorjetas e donativos: os clientes leem-no e escolhem o montante."
      },
      "customer-contact": {
        title: "Contacto para clientes",
        body: "Indique um e-mail e um site em Definições › Identidade: os seus clientes encontram-nos na página de pagamento."
      },
      "sales-dashboard": {
        title: "Estatísticas de vendas",
        body: "Total, evolução no tempo e parte de cada meio de pagamento: do dia ao ano, ou entre duas datas."
      },
      "payment-page": {
        title: "Página de pagamento",
        body: "Um link e um código QR permanentes: os seus clientes escrevem o montante e pagam, sem si."
      }
    },
    scenes: {
      amount: "24,50 CHF",
      business: "Café du Lac",
      rate: "8,1 %",
      term: "IVA",
      vatRate: "Taxa de IVA",
      chargingVat: "Recibo com IVA",
      sattle: "sattle.me",
      mail: "Email",
      // "Send"'s contacts: a person's name, a savings wallet, and their addresses shortened.
      contactName: "Alice",
      contactSavings: "Poupança",
      contactAddresses: { first: "alice@breez.tips", second: "bc1q7x…k3d0" },
      cardBefore: "12 400 sats",
      cardAfter: "135 540 sats",
      topUpSats: "+123 140 sats",
      topUpPaid: "Transferência · 100,00 CHF",
      savingsSats: "5 000 sats",
      contactSats: "9 240 sats",
      salesToday: "595,40 CHF",
      salesYear: "48 250,00 CHF",
      posterPhrase: "Deixe uma gorjeta",
      receiptBuiltIn: "Integrada",
      receiptAuto: "Automática",
      stripe: "Stripe",
      cardNumber: "•••• 4242",
      cardExpiry: "12/29",
      cardCode: "•••",
      pay: "Pagar",
      pageName: "Balcão",
      pageShop: "Loja",
      pageCreate: "Criar",
      pageKind: "Link e código QR permanentes",
      pageKindShort: "Link permanente"
    }
  }
};

export default pt;
