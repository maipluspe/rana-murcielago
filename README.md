# Rana vs Murciélago — Dilema del Prisionero

Juego multijugador en vivo basado en el ejercicio de **Dilema del Prisionero** del material
"Gestión de Stakeholders y Manejo de Conflictos" (Academia DECk). Pensado para jugarse en un
taller: hasta **6 personas a la vez**, organizadas en **3 mesas de 1 vs 1**, cada partida en
**sets de 5 rondas**.

## Cómo funciona el juego

En cada ronda, los dos jugadores eligen en simultáneo y en secreto una de dos estrategias:

- 🌿 **Rana** → cooperar
- 🦇 **Murciélago** → traicionar / defeccionar

Matriz de pagos (tal como figura en el material de clase):

|                | Rival: Rana | Rival: Murciélago |
|----------------|:-----------:|:------------------:|
| **Yo: Rana**        | 2 , 2 | 0 , 3 |
| **Yo: Murciélago**  | 3 , 0 | 1 , 1 |

- Ambos eligen Rana → los dos suman 2 (cooperación mutua).
- Ambos eligen Murciélago → los dos suman 1 (castigo mutuo).
- Uno elige Rana y el otro Murciélago → el que traiciona suma 3, el que cooperó suma 0.

Se juegan 5 rondas por set y al final se suman los puntos de cada jugador. El servidor permite
jugar otro set ("Revancha") sin salir de la sala.

## Estructura del proyecto

```
rana-murcielago/
├── server.js          # Servidor Express + Socket.io (lobby, salas, matriz de pagos)
├── package.json
└── public/
    ├── index.html      # Pantalla de juego para cada jugador
    └── tablero.html    # Tablero en vivo para el facilitador (ver las 3 mesas a la vez)
```

## Instalación local

Requiere Node.js 18 o superior.

```bash
cd rana-murcielago
npm install
npm start
```

El servidor queda escuchando en `http://localhost:3000` (o el puerto que definas en la
variable de entorno `PORT`).

- Jugadores: `http://localhost:3000/`
- Facilitador (ver las 3 mesas en vivo): `http://localhost:3000/tablero.html`

## Cómo se juega en el taller

1. El facilitador sube el servidor (ver "Despliegue" abajo) y comparte la URL con el grupo.
2. Cada uno de los 6 participantes abre la URL en su celular o notebook, escribe su nombre y
   toca **"Buscar partida"**.
3. El servidor empareja automáticamente a los jugadores de a dos, en orden de llegada, hasta
   completar **3 mesas simultáneas** (6 jugadores). Si ya hay 3 mesas jugando, el resto ve un
   aviso de "mesas ocupadas" y puede reintentar cuando termine una partida.
4. Cada mesa juega su set de 5 rondas de forma independiente. Al terminar, pueden pedir
   "Revancha" para jugar otro set contra el mismo rival, o salir y volver a emparejarse.
5. El facilitador puede proyectar `tablero.html` para que todo el grupo vea los puntajes de
   las 3 mesas en tiempo real — útil para el debrief posterior (comparar quién cooperó, quién
   traicionó, y qué pasó con la confianza y la reciprocidad, como en el Torneo de Axelrod).

## Configuración

En `server.js` podés ajustar:

- `MAX_ROOMS` (por defecto `3`) — cantidad de mesas simultáneas.
- `ROUNDS_PER_SET` (por defecto `5`) — rondas por set.
- `CHOICE_TIMEOUT_MS` (por defecto `30000`) — tiempo límite por ronda; si un jugador no elige
  a tiempo, se le asigna Murciélago automáticamente (poné `0` para desactivar el límite).

## Despliegue en un servidor

Cualquier hosting que corra Node.js funciona. Opciones simples:

### Render / Railway / Fly.io (gratis o económico)
1. Subí esta carpeta a un repositorio de GitHub.
2. Creá un nuevo servicio "Web Service" apuntando al repo.
3. Comando de build: `npm install` — comando de arranque: `npm start`.
4. La plataforma expone automáticamente una URL pública (https).

### Servidor propio / VPS
```bash
git clone <tu-repo>
cd rana-murcielago
npm install
npm start
# o dejarlo corriendo con un gestor de procesos:
npx pm2 start server.js --name rana-murcielago
```
Si hay un firewall, abrí el puerto configurado (por defecto 3000) o poné un proxy (nginx) que
redirija el puerto 80/443 hacia el proceso de Node.

### Nota sobre WebSockets
El juego usa Socket.io (WebSockets con fallback a polling), así que funciona detrás de la
mayoría de los proxys reverse estándar sin configuración especial. Si usás nginx como proxy,
asegurate de incluir las cabeceras de upgrade:

```nginx
location / {
    proxy_pass http://localhost:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
}
```
