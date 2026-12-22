# pt-tax: a lei fiscal portuguesa, à letra, no Claude e no ChatGPT

Os assistentes de IA respondem a perguntas fiscais com o que aprenderam há meses, e a lei muda todos os anos.
Este conector dá-lhes o texto em vigor do **CIRS, CIRC, CIVA (com as Listas I e II), RITI, Código do Imposto do Selo
(com a Tabela Geral) e Estatuto dos Benefícios Fiscais (EBF)**, tirado do Diário da República, com o diploma que alterou cada artigo e as datas de vigência
de cada redação. Também sabe o valor do IAS de cada ano, desde 2017.

É gratuito e não pede conta nem instalação: basta colar um endereço nas definições do Claude ou do ChatGPT.

## O que faz e o que não faz

- **Dá o texto literal**, com a fonte e as datas. Não resume nem parafraseia.
- **Compara com o Portal das Finanças** e avisa quando os dois textos não coincidem.
- **Avisa quando uma alteração a meio do ano pode aplicar-se ao ano inteiro.** Por exemplo, as taxas do art. 68.º
  do CIRS mudaram a 5 de novembro de 2026, mas aplicam-se aos rendimentos de todo o ano.
- **Não interpreta nem faz contas.** Isso fica a cargo do assistente, que pode errar. Num teste com o mesmo texto do
  art. 68.º, o Claude calculou 6 128,02 € de coleta para 30 000 € de rendimento coletável (certo), e o ChatGPT
  7 479,10 €, por aplicar a taxa média do escalão seguinte. **Confirme sempre os cálculos.**
- O texto é consolidado e não tem valor legal. Confirme no [Diário da República](https://diariodarepublica.pt) antes de citar.

## O endereço

```
https://pt-tax-mcp-50022474516.europe-west1.run.app/mcp
```

## No Claude (claude.ai)

1. No menu lateral, abra **Plugins** e carregue em **Add** → **Add custom connector**.
2. Cole o endereço em **Server URL** e carregue em **Continue**.
3. Dê-lhe um nome (por exemplo, "Lei fiscal PT"). Em **Sign-in method** deixe **No sign-in**, que já vem
   selecionado. Carregue em **Add**.
4. Na primeira pergunta, o Claude pede autorização para usar cada ferramenta. **Always allow** evita que pergunte
   de cada vez: as ferramentas só leem texto de lei.

Funciona no plano gratuito. Fica também disponível na app do Claude, com a mesma conta.

## No ChatGPT

1. No menu lateral, abra **Plugins** e carregue em **Add** → **Add custom MCP server**.
2. Dê-lhe um nome, cole o endereço em **Server URL** e escolha **No authentication** em **Authentication**.
3. Marque **I understand and want to continue** e carregue em **Create as a plugin** e depois em **Connect**.
4. Nas perguntas, refira o conector pelo nome ("Usa a Lei fiscal PT: …"). O ChatGPT nem sempre o escolhe sozinho.

Funciona no plano gratuito.

Os nomes dos menus estão aqui em inglês. Com a interface em português aparecem traduzidos.

## Perguntas para começar

- *Que taxa de IRS se aplica a um rendimento coletável de 30 000 € em 2026? Cita o artigo e o diploma que o alterou.*
- *Qual é a taxa de IVA do pão? Indica a verba da Lista I e o artigo do CIVA que fixa a taxa.*
- *Que artigos do Código do IRS mudaram em 2026, e por que diplomas?*
- *O que dizia o artigo 78.º-A do CIRS a 1 de janeiro de 2026, e o que diz hoje?*
- *Qual é o valor do IAS em 2026?*

## Privacidade

- O servidor regista apenas que ferramenta foi usada e sobre que código (por exemplo, "get_article CIRS"),
  nunca o texto da pergunta nem o que é pesquisado.
- A conversa em si é vista pela Anthropic ou pela OpenAI, como qualquer outra. Não inclua NIF, nomes ou
  outros dados de clientes.

## Atualização e limites

- Os dados são atualizados todas as semanas a partir do Diário da República. Para saber de quando são,
  pergunte "De quando são os dados da Lei fiscal PT?".
- O histórico começa na consolidação de base de cada código (a republicação de 2014, no CIRS e no CIRC).
  A Tabela Geral do Imposto do Selo começa em 2023.
  O EBF começa em julho de 2008, quando o Decreto-Lei n.º 108/2008 o republicou e renumerou os artigos.
- Ainda não inclui a LGT, o CIMI, o CIMT, o CPPT nem o RGIT.
- É um serviço gratuito, mantido por uma pessoa, sem garantia de disponibilidade.

Problemas ou sugestões: [abra uma issue no GitHub](https://github.com/pprimor/pt-tax-mcp/issues).
Detalhes técnicos, em inglês: [README.md](README.md).
