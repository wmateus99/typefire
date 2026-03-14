# Typefire

Jogo de digitação com 3 estágios (Fácil, Médio e Difícil), progressão em tempo real e persistência de pontuações em SQLite.

## Funcionalidades

- Cadastro temporário em memória no início da partida com **nome completo** e **código/ID**.
- Progressão automática por pontuação:
  - Fácil: 0+ pontos
  - Médio: 40+ pontos
  - Difícil: 90+ pontos
- Fim de jogo por **tempo esgotado** ou **desistência**.
- Salvamento no SQLite ao fim da partida.
  - Se o código não existe, o jogador é criado automaticamente.
  - Se já existe, o nome é atualizado e a nova pontuação é adicionada.
- Banco de frases/palavras também em SQLite.
- Ranking com:
  - Top 3 recordes (melhores pontuações registradas)
  - Ranking geral (melhor pontuação por jogador)

## Como executar

```bash
python3 server.py
```

Depois abra:

- http://localhost:8000

O arquivo de banco será criado automaticamente como `typefire.db`.
