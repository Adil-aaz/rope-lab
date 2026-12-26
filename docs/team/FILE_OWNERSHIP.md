# Кто меняет файлы

Все пути от корня репозитория. Таблица задаёт ответственность при открытом задании. Приоритет у более узкого ограничения. На старте разрешено только чтение. [Назначения и передача](INTEGRATION.md) · [Контракты](MODULE_CONTRACTS.md).

| Роль | Собственная область в рамках задания | Общая граница и кто нужен |
|---|---|---|
| 01 Lead | Корневые *.md, docs/team/tasks/, правила команды и протоколы | Координирует src/main.ts, index.html, src/style.css, package.json, package-lock.json, tsconfig.json, tools/offline.ts. Назначает одного автора вместе с затронутой ролью. Собирает кандидат после допуска |
| 02 Physics | Внутренние алгоритмы src/physics/model.ts, self.ts, pairs.ts, contact.ts, vectorBend.ts в src/physics/. Профильные исследования в tools/r01fix/ по заданию | src/physics/materials.ts и replay.ts — Lead и QA. src/physics/manipulation.ts — Gameplay. src/runner.ts, src/solver.worker.ts, src/physics/session.ts — Lead, Gameplay, Audio. src/physics/sound.ts — Audio |
| 03 Graphics | src/view.ts, src/game/braid.ts, src/game/workshop.ts и назначенные графические ресурсы | src/camera.ts и src/compass.ts — Gameplay. Проекция и зазоры в src/game/spatial.ts — автор Gameplay с Graphics. Физический снимок — Physics. Упаковка — Lead |
| 04 Gameplay | src/pointer.ts, src/game/grips.ts, src/game/grips.css, src/game/spatial.ts, интерфейс и подсказки src/lessons/ | src/game/shell.ts и shell.css — Lead, Audio при настройках. src/lessons/validator.ts, engine.ts, progress.ts и ghost.json в src/lessons/ — Lead и QA. Классификацию проверяет QA. Цели захвата — Physics |
| 05 Audio | src/game/audio.ts и назначенные звуковые файлы src/game/ | События src/physics/sound.ts пишет назначенный автор с Physics. Настройки и пауза — Gameplay. Положение слушателя — Graphics. Новые ресурсы и права — Lead |
| 06 QA | docs/team/reviews/, независимые проверки tests/ и tools/ по карточке | Сценарии и пути вывода согласует с владельцем стенда. Не исправляет производственный код. Не принимает свои изменения как независимый рецензент |

## Правила записи

- Карточку задачи ведёт Lead в интеграции. В своей ветке каждый ведёт только свой `docs/team/status/<роль>.md` и отдельный `docs/team/handoffs/<Task-ID>.md`. QA ведёт `docs/team/reviews/<Task-ID>.md`. Шаблоны не заменять.
- В `tests/` и `tools/` за каждым существующим файлом закрепить одного автора на время задачи. Автор может добавить свой тест, QA проверяет его независимо. В общих каталогах заранее согласовать уникальные пути. Не переписывать проверенные `results/` и `artifacts/`.
- Если путь отсутствует в таблице, его распределяет Lead. Два автора не правят один файл одновременно. При смене владельца первый фиксирует SHA и передаёт интерфейс, второй начинает только после сверки базы. На разных аккаунтах это правило распространяется и на одноимённые роли.
