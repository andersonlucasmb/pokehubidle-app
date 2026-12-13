// Emissor de eventos que roda igual no Node, no Electron e na WebView do Android.
// Faz só o que o núcleo usa do EventEmitter do Node: on, once, off, emit e companhia.

export class Emissor {
  #ouvintes = new Map();

  on(evento, fn) {
    if (!this.#ouvintes.has(evento)) this.#ouvintes.set(evento, []);
    this.#ouvintes.get(evento).push(fn);
    return this;
  }

  addListener(evento, fn) { return this.on(evento, fn); }

  once(evento, fn) {
    const uma = (...args) => { this.off(evento, uma); fn.apply(this, args); };
    uma.original = fn;
    return this.on(evento, uma);
  }

  off(evento, fn) {
    const lista = this.#ouvintes.get(evento);
    if (!lista) return this;
    const i = lista.findIndex((x) => x === fn || x.original === fn);
    if (i >= 0) lista.splice(i, 1);
    if (!lista.length) this.#ouvintes.delete(evento);
    return this;
  }

  removeListener(evento, fn) { return this.off(evento, fn); }

  removeAllListeners(evento) {
    if (evento === undefined) this.#ouvintes.clear();
    else this.#ouvintes.delete(evento);
    return this;
  }

  emit(evento, ...args) {
    const lista = this.#ouvintes.get(evento);
    if (!lista?.length) {
      // Igual ao Node: erro sem ninguém ouvindo não some calado.
      if (evento === 'error') throw args[0] instanceof Error ? args[0] : new Error(String(args[0]));
      return false;
    }
    for (const fn of [...lista]) fn.apply(this, args);
    return true;
  }

  listenerCount(evento) { return this.#ouvintes.get(evento)?.length ?? 0; }

  listeners(evento) { return (this.#ouvintes.get(evento) ?? []).map((x) => x.original ?? x); }
}
