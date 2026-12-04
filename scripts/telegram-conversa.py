#!/usr/bin/env python3
"""Conversa com o dono pelo Telegram (bot @lista_supermercado_bot) enquanto ele está longe do PC.

Só é usada quando o dono liga o modo remoto na sessão (skill telegram-remoto). A sessão manda a pergunta,
espera a resposta e segue o trabalho aqui mesmo.

Uso:
  python3 scripts/telegram-conversa.py iniciar                  liga o modo e descarta mensagens antigas
  python3 scripts/telegram-conversa.py perguntar "texto" [--foto ARQ ...] (foto, vídeo ou arquivo) [--horas N]
                                                                 manda e espera a resposta (padrão: 12 h)
  python3 scripts/telegram-conversa.py esperar [--horas N]       só espera a próxima mensagem
  python3 scripts/telegram-conversa.py enviar "texto" [--foto ARQ ...]   manda sem esperar
  python3 scripts/telegram-conversa.py encerrar ["texto"]        desliga o modo
  python3 scripts/telegram-conversa.py desligar-pc               avisa, desliga o modo e desliga o PC em 1 minuto
                                                                 (cancelar: shutdown -c)
  python3 scripts/telegram-conversa.py estado                    diz se o modo está ligado

Saída de perguntar/esperar (stdout), uma linha por mensagem recebida:
  RESPOSTA: <texto>          (foto recebida vira "FOTO: <caminho local>")
  ENCERRAR: <texto>          o dono mandou "voltei", "fim" ou "parar": sair do modo remoto
  DESLIGAR: <texto>          o dono pediu para desligar o PC: confirmar e rodar desligar-pc
  SEM RESPOSTA               o prazo acabou
Só aceita mensagens do chat TELEGRAM_CHAT_ID. Estado (offset) em _scratch/, fora do git. Nunca imprime o token.
"""
import json, mimetypes, os, sys, time, urllib.parse, urllib.request, uuid

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ESTADO = os.path.join(RAIZ, "_scratch", "telegram-conversa.json")
FOTOS = os.path.join(RAIZ, "_scratch", "telegram-recebidas")
PALAVRAS_FIM = {"voltei", "fim", "parar", "encerrar", "/fim", "/parar", "/voltei"}
PALAVRAS_DESLIGAR = {"desligar", "desliga", "/desligar", "desliga o pc", "desligar o pc", "desliga o computador",
                     "desligar o computador", "encerra e desliga", "encerrar e desligar"}
LIMITE = 4000


def env():
    vals = {}
    for linha in open(os.path.join(RAIZ, ".env"), encoding="utf-8"):
        if "=" in linha and not linha.lstrip().startswith("#"):
            k, v = linha.split("=", 1)
            vals[k.strip()] = v.strip().strip("'\"")
    return vals["TELEGRAM_BOT_TOKEN"], vals["TELEGRAM_CHAT_ID"]


TOKEN, CHAT = env()


def ler_estado():
    try:
        return json.load(open(ESTADO, encoding="utf-8"))
    except (OSError, ValueError):
        return {"ativo": False, "offset": 0}


def gravar_estado(st):
    os.makedirs(os.path.dirname(ESTADO), exist_ok=True)
    json.dump(st, open(ESTADO, "w", encoding="utf-8"))


def api(metodo, dados=None, arquivo=None, timeout=60):
    url = f"https://api.telegram.org/bot{TOKEN}/{metodo}"
    if arquivo:
        campo, caminho = arquivo
        borda = uuid.uuid4().hex
        corpo = b""
        for k, v in (dados or {}).items():
            corpo += f'--{borda}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
        tipo = mimetypes.guess_type(caminho)[0] or "application/octet-stream"
        corpo += (f'--{borda}\r\nContent-Disposition: form-data; name="{campo}"; '
                  f'filename="{os.path.basename(caminho)}"\r\nContent-Type: {tipo}\r\n\r\n').encode()
        corpo += open(caminho, "rb").read() + f"\r\n--{borda}--\r\n".encode()
        req = urllib.request.Request(url, data=corpo,
                                     headers={"Content-Type": f"multipart/form-data; boundary={borda}"})
    else:
        req = urllib.request.Request(url, data=urllib.parse.urlencode(dados or {}).encode())
    for tentativa in range(3):  # upload grande às vezes cai no meio (erro de SSL); tenta de novo
        try:
            return json.load(urllib.request.urlopen(req, timeout=timeout))
        except urllib.error.HTTPError as e:
            print(f"Telegram falhou: {e.code} {e.read().decode(errors='replace')[:200]}", file=sys.stderr)
            break
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            print(f"Telegram falhou (tentativa {tentativa + 1}): {e}", file=sys.stderr)
            time.sleep(5)
    return {"ok": False}


def mandar(texto, fotos=()):
    ok = True
    for i in range(0, len(texto), LIMITE) if texto else []:
        ok &= api("sendMessage", {"chat_id": CHAT, "text": texto[i:i + LIMITE],
                                  "disable_web_page_preview": "true"}).get("ok", False)
    for f in fotos:
        ext = os.path.splitext(f)[1].lower()
        metodo, campo = (("sendPhoto", "photo") if ext in (".png", ".jpg", ".jpeg", ".webp") and os.path.getsize(f) < 10e6
                         else ("sendVideo", "video") if ext in (".mp4", ".mov") else ("sendDocument", "document"))
        ok &= api(metodo, {"chat_id": CHAT}, (campo, f), timeout=300).get("ok", False)
    return ok


def baixar_foto(msg):
    fid = msg["photo"][-1]["file_id"] if msg.get("photo") else msg["document"]["file_id"]
    info = api("getFile", {"file_id": fid})
    if not info.get("ok"):
        return None
    caminho = info["result"]["file_path"]
    os.makedirs(FOTOS, exist_ok=True)
    destino = os.path.join(FOTOS, f"{msg['message_id']}{os.path.splitext(caminho)[1]}")
    urllib.request.urlretrieve(f"https://api.telegram.org/file/bot{TOKEN}/{caminho}", destino)
    return destino


def descartar_antigas(st):
    r = api("getUpdates", {"offset": -1, "timeout": 0})
    if r.get("ok") and r["result"]:
        st["offset"] = r["result"][-1]["update_id"] + 1


def esperar(horas):
    st = ler_estado()
    fim = time.time() + horas * 3600
    while time.time() < fim:
        r = api("getUpdates", {"offset": st["offset"], "timeout": 50, "allowed_updates": '["message"]'},
                timeout=70)
        if not r.get("ok"):
            time.sleep(10)
            continue
        linhas = []
        for u in r["result"]:
            st["offset"] = u["update_id"] + 1
            msg = u.get("message") or {}
            if str(msg.get("chat", {}).get("id")) != str(CHAT):
                continue
            texto = (msg.get("text") or msg.get("caption") or "").strip()
            if msg.get("photo") or msg.get("document"):
                caminho = baixar_foto(msg)
                if caminho:
                    linhas.append(f"FOTO: {caminho}")
            if texto.lower().rstrip(".!") in PALAVRAS_DESLIGAR:
                linhas.append(f"DESLIGAR: {texto}")
            elif texto.lower() in PALAVRAS_FIM:
                linhas.append(f"ENCERRAR: {texto}")
            elif texto:
                linhas.append(f"RESPOSTA: {texto}")
        gravar_estado(st)
        if linhas:
            print("\n".join(linhas))
            if any(l.startswith("ENCERRAR") for l in linhas):
                st["ativo"] = False
                gravar_estado(st)
            return 0
    print("SEM RESPOSTA")
    return 0


def pegar_opcoes(args):
    fotos, horas, resto = [], 12.0, []
    i = 0
    while i < len(args):
        if args[i] == "--foto":
            fotos.append(args[i + 1]); i += 2
        elif args[i] == "--horas":
            horas = float(args[i + 1]); i += 2
        else:
            resto.append(args[i]); i += 1
    return " ".join(resto), fotos, horas


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    cmd, (texto, fotos, horas) = sys.argv[1], pegar_opcoes(sys.argv[2:])
    st = ler_estado()
    if cmd == "iniciar":
        descartar_antigas(st)
        st["ativo"] = True
        gravar_estado(st)
        ok = mandar(texto or "Modo remoto ligado. Quando eu precisar de uma decisão, pergunto aqui. "
                    "Responda normalmente. Para encerrar, mande \"voltei\".")
        print("modo remoto ligado" if ok else "falhou")
        return 0 if ok else 1
    if cmd == "encerrar":
        st["ativo"] = False
        gravar_estado(st)
        mandar(texto or "Modo remoto desligado. Sigo pelo computador.")
        print("modo remoto desligado")
        return 0
    if cmd == "desligar-pc":
        st["ativo"] = False
        gravar_estado(st)
        mandar(texto or "Desligando o computador em 1 minuto. Até mais!")
        r = os.system("shutdown -h +1 'Lista da casa: desligamento pedido pelo Telegram' >/dev/null 2>&1")
        print("desligamento agendado para daqui a 1 minuto (cancelar: shutdown -c)" if r == 0 else "shutdown falhou")
        return 0 if r == 0 else 1
    if cmd == "estado":
        print("ligado" if st.get("ativo") else "desligado")
        return 0
    if cmd in ("perguntar", "enviar", "esperar") and not st.get("ativo"):
        print("modo remoto desligado: o dono não deu o sinal. Pergunte pelo terminal.")
        return 2
    if cmd in ("perguntar", "enviar"):
        if not mandar(texto, fotos):
            print("falhou ao enviar")
            return 1
        if cmd == "enviar":
            print("enviado")
            return 0
    if cmd in ("perguntar", "esperar"):
        return esperar(horas)
    sys.exit(__doc__)


if __name__ == "__main__":
    sys.exit(main())
