const EXPECTED_CONTRACT_VERSION = 3;
const STATUS = {
  ABSENT: 0,
  PENDING: 1,
  RESERVED: 2,
  TERMINAL: 3,
};
const LOSER_RESULT = {
  NOT_ATTEMPTED: 0,
  FRONTIER_CONFLICT: 2,
};
const SANDBOX_OUTCOME = {
  COMMITTED: 1,
  CAPABILITY_DENIED: 2,
  IMPORT_DENIED: 3,
  OUT_OF_FUEL: 4,
  INVALID_MODULE: 5,
  ABI_REJECTED: 6,
};

const copy = [
  {
    label: "До развилки",
    title: "Есть одно возможное действие",
    body:
      "Исходный мир получил внешнее наблюдение и положил сообщение актору. Пока это только обратимая запись: снаружи ничего не произошло.",
    next: "Разделить мир",
  },
  {
    label: "Обратимое вычисление",
    title: "Одна история стала двумя",
    body:
      "Обе ветви получили одинаковое намерение и одинаковую картину внешнего мира. Теперь их можно изменять независимо.",
    next: "Дать ветке A заявить действие",
  },
  {
    label: "Пересечение границы",
    title: "Ветка A получила позицию #1",
    body:
      "Ядро одним переходом связало ветку A с единственной следующей позицией реальности. Ветка B всё ещё помнит старую позицию #0.",
    next: "Проверить заявку ветки B",
  },
  {
    label: "Защита сработала",
    title: "Второй платёж остановлен",
    body:
      "Ветка B попыталась занять уже пройденную позицию #0. Rust-ядро вернуло явный FrontierConflict и не создало вторую заявку.",
    next: "Записать исход и объяснение",
  },
  {
    label: "Причинный след",
    title: "Результат можно объяснить",
    body:
      "Победившая ветвь записала успешный исход. Ядро связывает его с заявкой, акторным ходом, использованным правом и исходным внешним наблюдением.",
    next: "Повторить эксперимент",
  },
];

const elements = {
  status: document.querySelector("#engine-status"),
  contractVersion: document.querySelector("#contract-version"),
  claimFingerprint: document.querySelector("#claim-fingerprint"),
  fuelProof: document.querySelector("#fuel-proof"),
  stepCounter: document.querySelector("#step-counter"),
  stepButtons: [...document.querySelectorAll("[data-stage]")],
  forkPath: document.querySelector("#fork-path"),
  branchA: document.querySelector("#branch-a"),
  branchB: document.querySelector("#branch-b"),
  reality: document.querySelector("#reality-boundary"),
  causalTrace: document.querySelector("#causal-trace"),
  frontier: document.querySelector("#frontier-value"),
  claimCount: document.querySelector("#claim-count"),
  narrativeLabel: document.querySelector("#narrative-label"),
  narrativeTitle: document.querySelector("#narrative-title"),
  narrativeBody: document.querySelector("#narrative-body"),
  proofList: document.querySelector("#proof-list"),
  resetButton: document.querySelector("#reset-button"),
  nextButton: document.querySelector("#next-button"),
  eventItems: [...document.querySelectorAll("#event-log li")],
  sandboxButtons: [...document.querySelectorAll("[data-sandbox-sample]")],
  sandboxResult: document.querySelector("#sandbox-result"),
  sandboxResultMark: document.querySelector("#sandbox-result-mark"),
  sandboxResultLabel: document.querySelector("#sandbox-result-label"),
  sandboxResultTitle: document.querySelector("#sandbox-result-title"),
  sandboxResultBody: document.querySelector("#sandbox-result-body"),
  sandboxReplay: document.querySelector("#sandbox-replay"),
  sandboxState: document.querySelector("#sandbox-state"),
  sandboxEffect: document.querySelector("#sandbox-effect"),
  actorFile: document.querySelector("#actor-file"),
  effectCapability: document.querySelector("#effect-capability"),
  runUploadedActor: document.querySelector("#run-uploaded-actor"),
  uploadStatus: document.querySelector("#upload-status"),
};

let engine;
let currentStage = 0;
let uploadedActor;

function decodeSnapshot(encoded) {
  const value = encoded >>> 0;
  if ((value & 0x80000000) !== 0) {
    throw new Error("Rust-ядро отклонило неизвестный шаг сценария");
  }
  return {
    stage: value & 0x0f,
    worldCount: (value >>> 4) & 0x0f,
    frontier: (value >>> 8) & 0x0f,
    claimCount: (value >>> 12) & 0x0f,
    branchAStatus: (value >>> 16) & 0x03,
    branchBStatus: (value >>> 18) & 0x03,
    loserResult: (value >>> 20) & 0x03,
    outcomeResult: (value >>> 22) & 0x03,
    provenanceComplete: ((value >>> 24) & 0x01) === 1,
  };
}

function decodeFuelProbe(encoded) {
  const value = encoded >>> 0;
  return {
    required: value & 0xff,
    available: (value >>> 8) & 0xff,
    faulted: ((value >>> 16) & 0x01) === 1,
    intentCount: (value >>> 17) & 0x0f,
    statePreserved: ((value >>> 21) & 0x01) === 1,
  };
}

function decodeSandbox(encoded) {
  const value = encoded >>> 0;
  if (value === 0) {
    throw new Error("Sandbox отклонил параметры запуска");
  }
  return {
    outcome: value & 0x0f,
    effectPresent: ((value >>> 4) & 0x01) === 1,
    replayEqual: ((value >>> 5) & 0x01) === 1,
    statePreserved: ((value >>> 6) & 0x01) === 1,
    importDeniedBeforeTurn: ((value >>> 7) & 0x01) === 1,
    newState: (value >>> 8) & 0xffff,
    fuelExhausted: ((value >>> 24) & 0x01) === 1,
  };
}

function sandboxCopy(snapshot) {
  if (snapshot.outcome === SANDBOX_OUTCOME.COMMITTED) {
    return {
      kind: "success",
      mark: "✓",
      label: "Committed",
      title: `Состояние стало ${snapshot.newState}`,
      body: snapshot.effectPresent
        ? "Actor вернул допустимый результат и запрос эффекта, подкреплённый явно выданным capability. Сам эффект здесь ещё не выполняется."
        : "Actor получил только сериализованный контекст и вернул допустимый результат. Никакого внешнего действия он не просил.",
    };
  }
  if (snapshot.outcome === SANDBOX_OUTCOME.CAPABILITY_DENIED) {
    return {
      kind: "denied",
      mark: "×",
      label: "CapabilityDenied",
      title: "Просьба не стала действием",
      body:
        "Модуль попросил внешний эффект, но в его контексте не было соответствующего capability. Результат отклонён целиком, состояние осталось прежним.",
    };
  }
  if (snapshot.outcome === SANDBOX_OUTCOME.IMPORT_DENIED) {
    return {
      kind: "denied",
      mark: "×",
      label: "ImportDenied",
      title: "Часы отсутствуют в мире актора",
      body:
        "Модуль объявил импорт системных часов. Sandbox обнаружил его до actor-хода и не предоставил поддельную или скрытую замену.",
    };
  }
  if (snapshot.outcome === SANDBOX_OUTCOME.OUT_OF_FUEL) {
    return {
      kind: "denied",
      mark: "×",
      label: "OutOfFuel",
      title: "Бесконечный цикл остановлен",
      body:
        "Actor израсходовал фиксированные 50 000 единиц вычисления. Ход завершён явной ошибкой без частичного состояния и внешнего эффекта.",
    };
  }
  if (snapshot.outcome === SANDBOX_OUTCOME.INVALID_MODULE) {
    return {
      kind: "denied",
      mark: "×",
      label: "InvalidModule",
      title: "Файл не является допустимым actor-модулем",
      body:
        "Байты не прошли проверку WebAssembly или превысили лимит 64 КиБ. Код не запускался.",
    };
  }
  return {
    kind: "denied",
    mark: "×",
    label: "AbiRejected",
    title: "Контракт actor-v1 не соблюдён",
    body:
      "Модуль не экспортирует ожидаемые память и функции либо вернул некорректный результат. Никакое состояние не принято.",
  };
}

function renderSandbox(snapshot, selectedSample = null) {
  const copy = sandboxCopy(snapshot);
  elements.sandboxResult.classList.toggle("is-success", copy.kind === "success");
  elements.sandboxResult.classList.toggle("is-denied", copy.kind === "denied");
  elements.sandboxResultMark.textContent = copy.mark;
  elements.sandboxResultLabel.textContent = copy.label;
  elements.sandboxResultTitle.textContent = copy.title;
  elements.sandboxResultBody.textContent = copy.body;
  elements.sandboxReplay.textContent = snapshot.replayEqual
    ? "совпадает"
    : "НЕ совпадает";
  elements.sandboxState.textContent =
    snapshot.outcome === SANDBOX_OUTCOME.COMMITTED
      ? `7 → ${snapshot.newState}`
      : snapshot.statePreserved
        ? "7 → 7"
        : "не подтверждено";
  elements.sandboxEffect.textContent = snapshot.effectPresent
    ? "запрошен с правом"
    : "нет";
  elements.sandboxButtons.forEach((button) => {
    button.classList.toggle(
      "is-current",
      selectedSample !== null &&
        Number(button.dataset.sandboxSample) === selectedSample,
    );
  });
}

function runSandboxSample(sample) {
  if (!engine) {
    return;
  }
  renderSandbox(decodeSandbox(engine.rwm_sandbox_sample(sample)), sample);
}

function branchView(element, status, role, stage) {
  const subtitle = element.querySelector(".branch-subtitle");
  const intentStatus = element.querySelector(".branch-intent-status");
  const cursor = element.querySelector(".branch-cursor-value");
  const exists = status !== STATUS.ABSENT;
  const winner = role === "winner" && stage >= 2;
  const rejected = role === "loser" && stage >= 3;

  element.classList.toggle("is-present", exists);
  element.classList.toggle("is-winner", winner);
  element.classList.toggle("is-rejected", rejected);

  if (!exists) {
    subtitle.textContent = "ещё не существует";
    intentStatus.textContent = "—";
    cursor.textContent = "#0";
    return;
  }

  subtitle.textContent = "изолированная копия";
  cursor.textContent = winner ? "#1" : "#0";
  if (rejected) {
    intentStatus.textContent = "Отклонено";
  } else if (status === STATUS.TERMINAL) {
    intentStatus.textContent = "Succeeded";
  } else if (status === STATUS.RESERVED) {
    intentStatus.textContent = "Позиция #1";
  } else {
    intentStatus.textContent = "Ожидает";
  }
}

function proofFor(snapshot) {
  if (snapshot.stage === 0) {
    return [
      `Существует ${snapshot.worldCount} вычислительный мир.`,
      `Граница внешней реальности остаётся на позиции #${snapshot.frontier}.`,
      `Принято заявок: ${snapshot.claimCount}.`,
    ];
  }
  if (snapshot.stage === 1) {
    return [
      `Ядро хранит ${snapshot.worldCount} мира: источник и две ветви.`,
      "Обе ветви содержат одно и то же ожидающее намерение.",
      `Внешняя граница всё ещё #${snapshot.frontier}; действий снаружи нет.`,
    ];
  }
  if (snapshot.stage === 2) {
    return [
      `Внешняя граница продвинулась с #0 до #${snapshot.frontier}.`,
      `Ровно ${snapshot.claimCount} ветвь получила право на эту позицию.`,
      "Ветка B осталась на прежней картине реальности #0.",
    ];
  }
  if (snapshot.stage === 3) {
    return [
      snapshot.loserResult === LOSER_RESULT.FRONTIER_CONFLICT
        ? "Попытка ветки B завершилась FrontierConflict."
        : "Неожиданный результат проверки ветки B.",
      `После отказа граница осталась #${snapshot.frontier}.`,
      `Число принятых заявок осталось равным ${snapshot.claimCount}.`,
    ];
  }
  return [
    snapshot.outcomeResult === 1
      ? "У победившей заявки записан исход Succeeded."
      : "У заявки отсутствует ожидаемый терминальный исход.",
    snapshot.provenanceComplete
      ? "Причинная цепочка до request-001 полностью доступна."
      : "Причинная цепочка результата неполна.",
    "Неудачная ветвь не получила ни заявку, ни внешний исход.",
  ];
}

function render(stage) {
  if (!engine) {
    return;
  }

  const snapshot = decodeSnapshot(engine.rwm_demo_snapshot(stage));
  if (snapshot.stage !== stage) {
    throw new Error("WASM вернул состояние другого шага");
  }
  if (
    stage < 3 &&
    snapshot.loserResult !== LOSER_RESULT.NOT_ATTEMPTED
  ) {
    throw new Error("Отрицательная проверка произошла раньше выбранного шага");
  }
  if (
    stage === 4 &&
    (snapshot.outcomeResult !== 1 || !snapshot.provenanceComplete)
  ) {
    throw new Error("Финальный исход не имеет полной причинной цепочки");
  }

  currentStage = stage;
  document.body.dataset.stage = String(stage);
  elements.stepCounter.textContent = `Шаг ${stage + 1} из 5`;
  elements.stepButtons.forEach((button) => {
    const buttonStage = Number(button.dataset.stage);
    button.classList.toggle("is-current", buttonStage === stage);
    button.setAttribute("aria-current", buttonStage === stage ? "step" : "false");
  });
  elements.eventItems.forEach((item, index) => {
    item.classList.toggle("is-visible", index <= stage);
  });

  elements.forkPath.classList.toggle("is-active", stage >= 1);
  branchView(elements.branchA, snapshot.branchAStatus, "winner", stage);
  branchView(elements.branchB, snapshot.branchBStatus, "loser", stage);
  elements.reality.classList.toggle("is-advanced", snapshot.frontier > 0);
  elements.causalTrace.classList.toggle(
    "is-visible",
    snapshot.provenanceComplete,
  );
  elements.frontier.textContent = `#${snapshot.frontier}`;
  elements.claimCount.textContent = String(snapshot.claimCount);

  const stageCopy = copy[stage];
  elements.narrativeLabel.textContent = stageCopy.label;
  elements.narrativeTitle.textContent = stageCopy.title;
  elements.narrativeBody.textContent = stageCopy.body;
  elements.nextButton.textContent = stageCopy.next;
  elements.proofList.replaceChildren(
    ...proofFor(snapshot).map((line) => {
      const item = document.createElement("li");
      item.textContent = line;
      return item;
    }),
  );
}

async function loadEngine() {
  elements.stepButtons.forEach((button) => {
    button.disabled = true;
  });
  elements.sandboxButtons.forEach((button) => {
    button.disabled = true;
  });

  try {
    const response = await fetch("./world_wasm.wasm");
    if (!response.ok) {
      throw new Error(`WASM не загрузился: HTTP ${response.status}`);
    }
    const bytes = await response.arrayBuffer();
    const { instance } = await WebAssembly.instantiate(bytes);
    const exports = instance.exports;
    if (
      typeof exports.rwm_demo_contract_version !== "function" ||
      typeof exports.rwm_demo_snapshot !== "function" ||
      typeof exports.rwm_demo_claim_fingerprint !== "function" ||
      typeof exports.rwm_demo_fuel_probe !== "function" ||
      typeof exports.rwm_sandbox_sample !== "function" ||
      typeof exports.rwm_sandbox_upload_buffer !== "function" ||
      typeof exports.rwm_sandbox_upload_capacity !== "function" ||
      typeof exports.rwm_sandbox_run_uploaded !== "function" ||
      !(exports.memory instanceof WebAssembly.Memory)
    ) {
      throw new Error("WASM не содержит ожидаемый контракт демо");
    }
    const version = exports.rwm_demo_contract_version();
    if (version !== EXPECTED_CONTRACT_VERSION) {
      throw new Error(
        `Ожидался контракт ${EXPECTED_CONTRACT_VERSION}, получен ${version}`,
      );
    }

    engine = exports;
    const fingerprint = exports
      .rwm_demo_claim_fingerprint()
      .toString(16)
      .padStart(8, "0");
    elements.contractVersion.textContent = `v${version}`;
    elements.claimFingerprint.textContent = fingerprint;
    const fuel = decodeFuelProbe(exports.rwm_demo_fuel_probe());
    if (
      fuel.required !== 11 ||
      fuel.available !== 10 ||
      !fuel.faulted ||
      fuel.intentCount !== 0 ||
      !fuel.statePreserved
    ) {
      throw new Error("Отрицательная проверка топлива вернула неверный результат");
    }
    elements.fuelProof.classList.add("is-verified");
    elements.fuelProof.innerHTML = `
      <span class="fuel-proof-icon" aria-hidden="true">✓</span>
      <div>
        <strong>Лимит топлива сработал: ${fuel.required} &gt; ${fuel.available}</strong>
        <p>Состояние сохранено, внешних намерений создано: ${fuel.intentCount}.</p>
      </div>
    `;
    elements.status.classList.add("is-ready");
    elements.status.innerHTML =
      '<span class="engine-light" aria-hidden="true"></span>Rust/WASM готов';
    elements.nextButton.disabled = false;
    elements.stepButtons.forEach((button) => {
      button.disabled = false;
    });
    elements.sandboxButtons.forEach((button) => {
      button.disabled = false;
    });
    render(0);
    runSandboxSample(0);
  } catch (error) {
    elements.status.classList.add("is-error");
    elements.status.innerHTML =
      '<span class="engine-light" aria-hidden="true"></span>Ядро не запущено';
    elements.nextButton.textContent = "Запуск невозможен";
    elements.nextButton.disabled = true;
    elements.narrativeLabel.textContent = "Ошибка запуска";
    elements.narrativeTitle.textContent = "Браузер не получил Rust-ядро";
    elements.narrativeBody.textContent =
      error instanceof Error ? error.message : String(error);
  }
}

elements.nextButton.addEventListener("click", () => {
  render(currentStage === 4 ? 0 : currentStage + 1);
});

elements.resetButton.addEventListener("click", () => {
  render(0);
});

elements.stepButtons.forEach((button) => {
  button.addEventListener("click", () => {
    render(Number(button.dataset.stage));
  });
});

elements.sandboxButtons.forEach((button) => {
  button.addEventListener("click", () => {
    runSandboxSample(Number(button.dataset.sandboxSample));
  });
});

elements.actorFile.addEventListener("change", async () => {
  const [file] = elements.actorFile.files;
  uploadedActor = undefined;
  elements.runUploadedActor.disabled = true;
  if (!file) {
    elements.uploadStatus.textContent = "Файл пока не выбран.";
    return;
  }
  const capacity = engine?.rwm_sandbox_upload_capacity() ?? 0;
  if (file.size === 0 || file.size > capacity) {
    elements.uploadStatus.textContent =
      `Файл ${file.name} имеет размер ${file.size} байт; допустимо от 1 до ${capacity}.`;
    return;
  }
  uploadedActor = new Uint8Array(await file.arrayBuffer());
  elements.uploadStatus.textContent =
    `${file.name} · ${uploadedActor.byteLength} байт · готов к запуску`;
  elements.runUploadedActor.disabled = false;
});

elements.runUploadedActor.addEventListener("click", () => {
  if (!engine || !uploadedActor) {
    return;
  }
  const pointer = engine.rwm_sandbox_upload_buffer();
  const capacity = engine.rwm_sandbox_upload_capacity();
  if (uploadedActor.byteLength > capacity) {
    throw new Error("Размер actor-модуля изменился после проверки");
  }
  new Uint8Array(
    engine.memory.buffer,
    pointer,
    uploadedActor.byteLength,
  ).set(uploadedActor);
  const scenario = elements.effectCapability.checked ? 1 : 0;
  const snapshot = decodeSandbox(
    engine.rwm_sandbox_run_uploaded(uploadedActor.byteLength, scenario),
  );
  renderSandbox(snapshot);
  elements.uploadStatus.textContent =
    `Выполнено два детерминированных прогона: ${snapshot.replayEqual ? "результаты совпали" : "обнаружено расхождение"}.`;
});

await loadEngine();
