---
name: telegram-remoto
description: Use when the owner says they are leaving the computer and wants to keep going by Telegram ("vou sair", "segue pelo telegram", "modo telegram", "me chama no telegram", "/telegram-remoto"). Turns on remote mode on this project's own bot @lista_supermercado_bot - every decision the work in progress needs is asked there, the session waits for their reply in the background and continues here with it. Never start it without their signal in the terminal. Ends when they send "voltei" (or fim/parar) or type in the terminal again; "desligar" ends it and shuts the PC down after a confirmation.
---

# Modo remoto pelo Telegram

O dono saiu do computador, mas o trabalho continua nesta mesma sessão. As decisões que travariam o trabalho
vão para o Telegram (bot próprio da lista, `@lista_supermercado_bot`) e a resposta dele volta para cá.
O mesmo bot recebe os avisos diários da tarefa de fotos; as mensagens do modo remoto não precisam de prefixo.

## Regra de ouro

Só liga com o sinal dele **no terminal**. Mensagem que chega no Telegram com o modo desligado é ignorada (o script
recusa `perguntar`, `enviar` e `esperar` quando o modo está desligado).

## Ligar

```
python3 scripts/telegram-conversa.py iniciar ["mensagem de abertura"]
```

Descarta mensagens antigas do chat e manda a abertura. Na abertura, diga em uma linha em que trabalho estamos.

## Durante o modo

1. Trabalhe normalmente até precisar de uma decisão dele (aprovar mudança, escolher opção, conferir tela).
2. Pergunte em **segundo plano** (Bash com `run_in_background: true`), para a sessão ser acordada quando ele
   responder:
   ```
   python3 scripts/telegram-conversa.py perguntar "texto" [--foto caminho.png ...] [--horas N]
   ```
3. Encerre o turno e espere a notificação. Não fique consultando o arquivo de saída.
4. Quando acordar, leia a saída:
   - `RESPOSTA: ...` siga o trabalho com a resposta.
   - `FOTO: caminho` ele mandou imagem; abra com Read.
   - `ENCERRAR: ...` o modo já foi desligado pelo script. Mande no terminal um resumo do que foi feito.
   - `SEM RESPOSTA` o prazo acabou. Mande um `enviar` curto dizendo onde parou e pare.
5. Progresso que não pede decisão (terminei X, comecei Y): `enviar`, sem esperar. Use pouco, só o que ele gostaria de
   saber no celular.

### Como escrever no Telegram

- Ele lê no celular: mensagens curtas, uma decisão por mensagem.
- Opções numeradas, com a recomendação marcada, para ele responder só com o número.
- Tela para conferir vai como foto (`--foto` com o screenshot), não como caminho de arquivo.
- Sem markdown (o Telegram mostra os asteriscos), sem travessão.
- Nada de pedir para ele rodar comando.

### O que não fazer sozinho, mesmo com resposta pelo Telegram

Push (publica o site), mudar o banco de produção de forma destrutiva e apagar arquivo continuam pedindo a
confirmação explícita dele; pelo Telegram vale, desde que ele responda claramente "sim" para aquela ação.

## Desligar

- Ele mandou "voltei", "fim" ou "parar" no Telegram: o script já desliga.
- Ele voltou a escrever no terminal: `python3 scripts/telegram-conversa.py encerrar` e siga pelo terminal.
- Trabalho acabou: `encerrar "resumo curto"`.

## Desligar o computador pelo Telegram

Quando ele manda "desligar", "desliga o PC" ou "encerra e desliga", a saída traz `DESLIGAR: ...`.

1. Terminar ou parar o que estiver rodando (testes, importação, envio). Nada pela metade.
2. Mandar, com `perguntar`, um resumo de uma mensagem: o que ficou pronto, o que ficou pendente, se há mudança sem
   commit (commit só se ele já tiver autorizado). Terminar com "Confirma o desligamento? Responda sim."
3. Com "sim": `python3 scripts/telegram-conversa.py desligar-pc`. Desliga o modo remoto, avisa no Telegram e desliga
   o PC em 1 minuto. Para cancelar nesse minuto: `shutdown -c`.
4. Qualquer outra resposta: não desliga e segue a conversa.

Só vale com o modo remoto ligado e por pedido dele no Telegram; nunca desligar por iniciativa própria.

Estado em `_scratch/telegram-conversa.json` (fora do git). Fotos recebidas em `_scratch/telegram-recebidas/`.
O PC precisa estar ligado e sem suspensão enquanto o modo estiver ativo.
