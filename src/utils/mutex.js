/** Простейший асинхронный мьютекс: задачи выполняются строго по очереди. */
export class Mutex {
  #tail = Promise.resolve();

  run(task) {
    const result = this.#tail.then(() => task());
    // Ошибка одной задачи не должна ломать очередь.
    this.#tail = result.catch(() => {});
    return result;
  }
}
