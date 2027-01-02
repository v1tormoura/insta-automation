'use strict';

/** No máximo `vagas` ao mesmo tempo; os demais esperam na ordem. `pegar()` devolve quem solta (uma vez só). */
function semaforo(vagas) {
  let livres = Math.max(1, vagas);
  const espera = [];
  return {
    async pegar() {
      if (livres > 0) livres--;
      else await new Promise(r => espera.push(r));
      let solta = false;
      return () => {
        if (solta) return;
        solta = true;
        const proximo = espera.shift();
        if (proximo) proximo(); else livres++;
      };
    },
  };
}

module.exports = { semaforo };
