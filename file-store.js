(function () {
  "use strict";
  const DB_NAME = "carewell-private-files";
  const STORE = "documents";

  function openDb() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not open the private file store."));
    });
  }

  async function run(mode, operation) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = operation(tx.objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Private file storage failed."));
      tx.oncomplete = () => db.close();
      tx.onerror = () => { db.close(); reject(tx.error || new Error("Private file storage failed.")); };
    });
  }

  window.CareWellFiles = {
    save(id, file) {
      return run("readwrite", (store) => store.put({ id, name: file.name, type: file.type, blob: file, savedAt: new Date().toISOString() }));
    },
    get(id) {
      return run("readonly", (store) => store.get(id));
    },
    async download(id) {
      const record = await this.get(id);
      if (!record) throw new Error("The report file is unavailable on this device.");
      const url = URL.createObjectURL(record.blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = record.name || "carewell-report.pdf";
      link.click();
      URL.revokeObjectURL(url);
    }
  };
})();
