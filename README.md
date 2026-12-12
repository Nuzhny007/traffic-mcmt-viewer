# TrafficMCMT Viewer

Веб-визуализация MCMT-треков в реальном времени: **deck.gl 9 + MapLibre GL JS + React 18 + TypeScript + Vite**.

[![Multi-Camera Traffic Monitoring and Real-Time Emissions Estimation](https://img.youtube.com/vi/th-gl34tfKE/0.jpg)](https://youtu.be/th-gl34tfKE)

## Требования

- Node.js ≥ 22 (проверено на 26.13.0 LTS)
- npm ≥ 10

> В Windows PowerShell скрипты `npm.ps1` могут быть заблокированы Execution Policy.
> В этом случае используйте `npm.cmd` (например, `npm.cmd install`).

## Запуск

```powershell
npm.cmd install
npm.cmd run dev
```

Приложение откроется на http://localhost:5173.

### Реальный backend (этап 2b)

Viewer совместим с C++ `trafficmcmt_map_gateway` из репозитория [TrafficMCMT](https://github.com/Nuzhny007/TrafficMCMT).
Gateway читает JSONL с треклетами и отдаёт протокол v1 по адресу
`ws://localhost:8080/ws` (health: `http://localhost:8080/health`), раз в
`feed.heartbeat_s` присылая `heartbeat`.

```powershell
# Auburn / Toomer's Corner, две камеры
cd ..\TrafficMCMT
.\build\local-release\Release\trafficmcmt_map_gateway.exe `
  --input build\datasets\auburn_toomer\combined.jsonl `
  --config configs\map_feed.yaml --port 8080 --speed 1 --loop

# Aire, одна камера
.\build\local-release\Release\trafficmcmt_map_gateway.exe `
  --input build\datasets\aire\cam-01.jsonl `
  --config configs\map_feed_aire.yaml --port 8080 --speed 1 --loop
```

`--loop` повторяет запись; без него gateway замолкает после конца replay.
Viewer один раз подстраивает карту под присланные `camera_zones`, поэтому
переключаться между Aire и Auburn можно без правки `.env` (при смене набора
данных перезагрузите страницу). Авто-fit отключается через
`VITE_MAP_AUTOFIT=false`.

Если в конфиге gateway есть блок `emissions` с `enabled: true` (он есть в обоих
конфигах), дополнительно приходит `emission_grid` — поле концентраций
Gaussian puff модели, 120×90 ячеек, 1 Гц. Панель «Концентрации» показывает
NOx/CO/PM2.5/PM10/CO2 и позволяет включить/выключить слой и переключить
загрязнитель. Без этого блока viewer работает как этап 2b.

### Mock-сервер (запасной вариант)

В репозитории есть генератор потока на Python/aiohttp — он имитирует C++
бэкенд: 60 треков, 10 Гц, зоны камер, heartbeat, периодические `id_merge`,
`tracks_remove` и `emission_grid` (120×90, 1 Гц, пять загрязнителей).
Удобен, когда C++ gateway не собран, и для нагрузочных прогонов.

```powershell
pip install -r mock/requirements.txt
npm.cmd run mock
```

Параметры задаются переменными окружения: `MOCK_HOST`, `MOCK_PORT`,
`MOCK_TICK_HZ`, `MOCK_TRACKS` (например, `1000` для нагрузки) и
`MOCK_EMISSIONS=0`, чтобы отключить кадры концентраций. Без запущенного
источника приложение показывает статус `offline` и баннер с подсказкой.

## Панель управления

Верхний правый угол: фильтры по классам и камерам (с счётчиками), переключатели
хвостов и зон, минимальная скорость, поиск трека по номеру и сброс.
Прозрачность слоя концентраций — в панели «Концентрации».

| Действие | Как |
|---|---|
| Класс вкл/выкл | клик по чипу или цифра `1`–`6` |
| Только этот класс | двойной клик по чипу или `Shift`+цифра |
| Хвосты / зоны | тумблеры или `H` / `Z` |
| Выбрать трек | клик по маркеру или поиск `#1042` + Enter |
| Сброс выбора и поиска | `Esc` |

Состояние фильтров кодируются в URL (`?classes=car,truck&cams=1&trails=0&q=1042`)
и восстанавливаются при перезагрузке, так что ссылку на конкретный вид можно
передавать коллегам. Без параметров в URL берётся последнее состояние из
`localStorage`.

## Язык интерфейса

Весь текст интерфейса вынесен в каталоги `src/i18n/en.ts` и `src/i18n/ru.ts`
(ключи совпадают, русский каталог типизирован по английскому). По умолчанию
включён **английский**. Переключатель языка — в правой части шапки; выбор
запоминается в `localStorage` (`trafficmcmt-language`). Для ссылок и записи
демо язык можно задать параметром URL:

```text
?lang=en   # английский
?lang=ru   # русский
```

Параметр `?lang=` имеет приоритет над сохранённым выбором при открытии ссылки;
переключение языка в интерфейсе сохраняет новый выбор и обновляет `?lang=`,
если он был в URL. Значение `<html lang>` обновляется автоматически.

## Демо-режим (`?demo=1`, `?demo=auburn`, `?demo=cityflow`)

Одно окно 1920×1080 для записи демонстрационного ролика.

`?demo=1` — одна камера (Aire): слева видео камеры
(`public/demo/Relaxing_highway_traffic.mp4`) с CarsCounting-оверлеем из живого
WS-потока — каждый объект своим цветом (палитра по ID), его хвост и подпись
«ID · скорость». Треки проецируются на кадр обратной гомографией по
контрольным точкам из `geo_bind.ini` (`src/demo/homography.ts`);
воспроизведение видео синхронизируется с метками времени потока
(`src/demo/demoClock.ts`). Справа — карта: треки, хвосты, зона камеры и слой
концентраций; под видео — панель «Выбросы» с накопленной массой по каждому
загрязнителю (аддитивное поле `totals_g`, г) и текущими г/с, обновление 1 Гц.

`?demo=auburn` — две синхронные камеры одного перекрёстка (Auburn, AL,
Toomer's Corner): два видео (`public/demo/auburn-cam-01.mp4` и
`auburn-cam-02.mp4`) рядом, под ними общая карта и панель выбросов. Обе камеры
экспортированы с общим `--geo-origin 32.606456,-85.481891` и одним
`--start-epoch-ms`, поэтому их треки ложатся на одну карту, а видео
синхронизируются по одним и тем же меткам времени.

Треклеты проходят кросс-камерную ассоциацию до записи: `trafficmcmt_associate`
собирает полные треки MTT и склеивает один автомобиль на двух камерах в один
`global_id`. Gateway получает карту идентичностей через `--global-ids`, поэтому:

* на карте один маркер на автомобиль, а не по маркеру с каждой камеры;
* в `tracks_update` приходят `views[]` — проекции одного `global_id` в каждую
  камеру, и оверлей обоих видео показывает **один и тот же номер**;
* вид камеры, которая перестала видеть объект, гаснет по своему TTL, не
  удерживая чужую проекцию.

Экспорт и ассоциация выполняются из репозитория TrafficMCMT:

```powershell
cd ..\TrafficMCMT
powershell -ExecutionPolicy Bypass -File scripts/run_auburn_demo.ps1
```

Скрипт использует лучшие по качеству настройки, измеренные в проекте:
YOLO26m (TensorRT FP16, conf 0.35), ByteTrack (0.3/0.3/0.8, buffer 30),
res101_384 vehicle ReID (input 384×384, stride 25), robust-track filter и
`--min-trace 15`. Подробный разбор старых и новых параметров —
[`docs/auburn-demo-quality.md`](https://github.com/Nuzhny007/TrafficMCMT/blob/main/docs/auburn-demo-quality.md).

`?demo=cityflow` — четыре синхронные камеры CityFlow validation S02
(`c006..c009`): четыре видео в ряд, под ними общая карта и панель выбросов.
Клипы обрезаны по общему окну 30–155 с с учётом смещений
`cam_timestamp/S02.txt`, а экспорт выполнен с общим
`--geo-origin 42.491916,-90.723723`, поэтому треки всех камер ложатся на одну
карту. GT-треклеты проходят кросс-камерную ассоциацию
(`associate_cluster.jsonl`, IDF1 0.991) и получают общий `global_id`: один
автомобиль на всех четырёх видео подписан одинаково, а на карте даёт один
маркер. Подготовка ассетов и запись:

```powershell
npm.cmd run demo:prepare:cityflow      # нарезка mp4 + gt_tracklets/global_ids
npm.cmd run build
npm.cmd run demo:record:cityflow       # → demo/cityflow-quad-demo.mp4
```

`scripts/prepare-cityflow-demo.mjs` читает исходные `vdo.avi` и артефакты
TrafficMCMT (`build/datasets/cityflow_s02_map/gt_tracklets.jsonl`,
`build/datasets/cityflow_s02_mtmc_384/associate_cluster.jsonl`), пишет
`public/demo/cityflow-s02-c006..c009.mp4` (1280×720) и
`build/datasets/cityflow_s02_demo/{gt_tracklets,global_ids}.jsonl`. Исходный
датасет ожидается в `C:\work\dataset\CityFlow\archive\validation\S02`
(переопределяется `--source`).

Сценарий ведёт встроенный режиссёр (`src/demo/director.ts`): 0–35 с — только
объекты и треки → 35–75 с — слой NOx поверх треков → 75–115 с — переключение
на PM2.5 → финал с автовыбором трека. Запись ролика:

```powershell
npm.cmd run build
npm.cmd run demo:record            # Aire → demo/trafficmcmt-demo.mp4
npm.cmd run demo:record:auburn     # Auburn (две камеры) → demo/auburn-dual-demo.mp4
npm.cmd run demo:record:cityflow   # CityFlow (четыре камеры) → demo/cityflow-quad-demo.mp4
```

Скрипт `scripts/record-demo.mjs` (`--scene aire|auburn|cityflow`) сам
поднимает `trafficmcmt_map_gateway` на экспорте сцены (для Aire —
`cam-01-demo.jsonl`, ~3 мин треклетов: `scripts/run_aire.ps1` c
`-MaxFrames 5400`; для Auburn — `build/datasets/auburn_demo_opt/cam-01.jsonl`
+ `cam-02.jsonl` и `global_ids.jsonl` от `scripts/run_auburn_demo.ps1`, конфиг
`configs/map_feed_auburn_demo.yaml`; для CityFlow —
`build/datasets/cityflow_s02_demo/gt_tracklets.jsonl` + `global_ids.jsonl`,
конфиг `configs/map_feed_cityflow_s02.yaml`), стартует `vite preview`,
открывает окно Edge и снимает сценарий через CDP, собирая кадры в mp4 через
ffmpeg. `--skip-gateway` — подключиться к уже запущенному.

Gateway запускается только после того, как страница загрузит и забуферизует
клипы, поэтому replay-часы не успевают уйти далеко вперёд. Плеер выравнивается
по часам данных **один раз** (пока стоит на паузе), а затем играет, подгоняя
мелкий дрейф скоростью воспроизведения. Повторный seek на каждом кадре
недопустим: seek играющего mp4 занимает около секунды, и порог дрейфа
превращается в бесконечный цикл seek'ов — видео стоит на первом кадре, пока
оверлей живёт своей жизнью.

## Производительность

`npm run perf` поднимает mock на 1000 треков, отдаёт production-сборку и меряет
время кадра в headless Edge (программный WebGL, 1370×758 — заведомо худший
случай, чем настоящий GPU):

| Сценарий | FPS | p95 кадра |
|---|---|---|
| 1000 треков + выбросы | 53 | 21.3 мс |
| 1000 треков, фильтр «только авто» (≈25 %) | 60 | 18.6 мс |
| 60 треков (масштаб датасета Aire) | 60 | 18.1 мс |

Бюджет зафиксирован в скрипте (p95 ≤ 22 мс, ≥ 50 FPS); при регрессе `npm run
perf` падает. Пороги можно переопределить: `npm run perf -- --tracks 2000
--threshold-ms 25`.

## Скрипты

| Команда | Назначение |
|---|---|
| `npm run dev` | dev-server с HMR |
| `npm run build` | typecheck + production-сборка в `dist/` |
| `npm run preview` | локальный просмотр `dist/` |
| `npm run typecheck` | только проверка типов |
| `npm test` | unit-тесты (Vitest) |
| `npm run perf` | профиль производительности на 1000 треках (headless Edge) |
| `npm run demo:prepare:cityflow` | нарезка CityFlow S02 mp4 и GT/global-id JSONL |
| `npm run demo:record:cityflow` | запись четырёхкамерного CityFlow-демо |
| `npm run mock` | mock WebSocket-сервер (Python/aiohttp) |

## Конфигурация

Скопируйте `.env.example` в `.env` и при необходимости измените:

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `VITE_WS_URL` | `ws://localhost:8080/ws` | WebSocket бэкенда |
| `VITE_WS_TIMEOUT_MS` | `15000` | переподключение после тишины, мс |
| `VITE_TRACK_TTL_MS` | `8000` | удаление треков без обновлений, мс |
| `VITE_MAP_ANIMATE` | `true` | интерполяция между кадрами 10 Гц по времени потока |
| `VITE_MAP_STYLE` | CARTO dark matter | стиль MapLibre |
| `VITE_MAP_AUTOFIT` | `true` | подстроить карту под первые зоны/треки |
| `VITE_MAP_FIT_EXPAND` | `2` | отзум авто-fита: расширение границ вокруг центра (1 — как есть) |
| `VITE_MAP_LON/LAT/ZOOM` | Aire, 5.9745 / 45.5268 / 16 | начальный вид (если авто-fit выключен) |

## Структура

```
src/
  config.ts                 # env → конфиг приложения
  types/tracking.ts         # протокол WS v1 и типы сообщений
  domain/classes.ts         # классы объектов, цвета, подписи
  domain/clock.ts           # монотонные часы для живых данных
  domain/motion.ts          # интерполяция по времени потока, dead reckoning, затухание
  domain/filter.ts          # фильтр треков и разбор «#1042»
  store/trackingStore.ts    # Zustand: соединение, зоны, выбор, статистика
  store/viewStore.ts        # Zustand: фильтры и слои + URL/localStorage
  store/i18nStore.ts        # Zustand: язык + localStorage/?lang=
  i18n/en.ts, i18n/ru.ts    # каталоги строк интерфейса
  i18n/useTranslation.ts    # хук t() для компонентов
  net/protocol.ts           # валидация кадров WS
  net/wsClient.ts           # reconnect, heartbeat watchdog, backoff
  net/trackBuffer.ts        # SoA-буфер и часы потока: слоты, хвосты, виды камер
  net/emissionBuffer.ts     # последний emission_grid (вне React)
  net/feed.ts               # склейка сокета, буферов и store
  emissions/palette.ts      # цветовые шкалы и растеризация поля
  hooks/useFps.ts           # счётчик FPS
  hooks/useSelectedTrack.ts # выбранный трек из буфера (низкая частота)
  layers/                   # фабрики слоёв deck.gl
  components/MapView.tsx    # MapLibre + MapboxOverlay + rAF-цикл
  components/ControlPanel.tsx # классы/камеры/слои/поиск
  components/TrackDetails.tsx # карточка выбранного трека
  components/EmissionPanel.tsx # панель концентраций
  components/LanguageSwitcher.tsx # переключатель en/ru
  demo/staticData.ts        # статические данные для unit-тестов
mock/
  mock_server.py            # генератор потока (Python/aiohttp)
  requirements.txt
scripts/perf-smoke.mjs      # профиль производительности (CDP + mock)
docs/protocol.md            # описание протокола WS v1
```

## Версии и совместимость

Проверенные версии:

| Пакет | Версия |
|---|---|
| React / React DOM | 18.3.1 |
| deck.gl (`deck.gl`, `@deck.gl/*`) | 9.4.1 |
| MapLibre GL JS | 6.16.0 |
| react-map-gl | 8.1.3 |
| Zustand | 5.0.16 |
| Vite | 8.3.5 |
| TypeScript | 7.0.2 |

Особенности, которые важно сохранить при обновлении зависимостей:

1. **`optimizeDeps.exclude: ['maplibre-gl']`** в `vite.config.ts`.
   MapLibre создаёт worker через `new Worker(new URL(...), { type: 'module' })`.
   Предварительная сборка зависимостей Vite переписывает URL, и worker не
   запускается — карта остаётся пустой, `isStyleLoaded()` возвращает `false`.
2. **`interleaved: false`** у `MapboxOverlay`. В interleaved-режиме deck.gl 9.4
   вызывает `map.transform.height`, которого нет в текущей связке с MapLibre,
   и падает с `TypeError: Cannot read properties of undefined (reading 'height')`.
   Overlaid-режим рендерит deck.gl в отдельный canvas поверх карты; выбор
   объектов при этом работает через `MapboxOverlay.pickObject`.
3. **`StrictMode` отключён** в `src/main.tsx`. В dev-режиме он монтирует эффекты
   дважды, из-за чего `useControl` регистрирует `MapboxOverlay` два раза и
   ломает рендеринг. Вернуть после того, как overlay станет StrictMode-совместимым.
4. `MapboxOverlay` должен находиться **внутри** `<Map>`: `useControl` берёт
   экземпляр карты из React-контекста, доступного только детям карты.

## Статус

- [x] **Этап 0** — каркас Vite + React + TS, карта MapLibre, `MapboxOverlay`,
      статические `PolygonLayer` (зоны камер) и `ScatterplotLayer` (треки),
      `PathLayer` (хвосты), выбор трека, FPS-счётчик, базовый store и типы протокола.
- [x] **Этап 1** — уточнение слоёв и стилей: единые фабрики `src/layers/*`
      (точки, хвосты, зоны камер с подписями, слой концентраций), палитра
      классов, подсветка и карточка выбранного трека, сглаженные хвосты,
      стилизованные панели HUD.
- [x] **Этап 2** — WebSocket-клиент с reconnect/backoff и heartbeat-контролем,
      валидация кадров, mock-сервер на Python/aiohttp (60 треков @ 10 Гц),
      live-зоны камер, `id_merge`, TTL-очистка, счётчики треков и сообщений.
      Высокочастотные данные идут в мутабельный SoA `TrackBuffer`, deck.gl
      обновляется из `requestAnimationFrame` — без React-рендера на сообщение.
- [x] **Этап 2b** — совместимость с C++ `trafficmcmt_map_gateway`:
      `tracks_remove`, `snapshot` при подключении, `speed_kmh`, `trail` только
      при первом объявлении, авто-fit карты под Aire/Auburn, heartbeat раз в
      `feed.heartbeat_s` и watchdog на 15 с.
- [x] **Этап 2c** — слой концентраций: `emission_grid` (base64 float32,
      120×90 @ 1 Гц), `BitmapLayer` с логарифмической цветовой шкалой,
      переключение NOx/CO/PM2.5/PM10/CO2 и видимости слоя, панель статистики.
- [x] **Этап 3a** — сглаживание движения: dead reckoning по `velocity` не дальше 150 мс,
      хвост дотягивается до анимированного маркера, потерянные треки гаснут,
      TTL и анимация считаются по монотонным часам (`performance.now()`).
- [x] **Этап 3b** — typed-array буферы (SoA): треки лежат в плоских
      `Float64Array`/`Float32Array`/`Uint8Array` колонках, индексируемых плотным
      слотом; хвосты — строки фиксированной длины в одном массиве, виды камер —
      отдельные колонки по `camera_id`. Удаление — swap-remove, поиск по id —
      `Map<number, slot>`. Слои deck.gl читают колонки через `*At()` и
      preallocated `target`, поэтому на сообщение и кадр не создаётся объектов;
      материализация в `LiveTrack` осталась только для карточки трека и тестов.
- [x] **Этап 3c** — интерполяция по времени потока: `tracks_update.timestamp`
      задаёт часы данных, а рендер идёт на один кадр позади последнего сэмпла,
      поэтому маркер линейно интерполируется между двумя реальными
      наблюдениями, а не экстраполируется по скорости; за пределами окна
      остаётся ограниченное dead reckoning. Те же часы использует
      демо-оверлей, так что видео и треки синхронны по времени потока, а не по
      времени получения пакетов. При остановке/перемотке потока часы
      замирают или сбрасываются.
- [x] **Этап 4** — 1000 треков с 40-точечными хвостами держат 53–55 FPS
      (p95 ≈ 21 мс) в headless-браузере с программным WebGL; профиль
      `npm run perf` не даёт этому молча деградировать.
- [x] **Этап 5** — фильтры и панель управления: классы и камеры (с счётчиками),
      хвосты, зоны, минимальная скорость, поиск по номеру трека, прозрачность
      концентраций; состояние живёт в URL и localStorage.
- [x] **Локализация** — английский и русский каталоги (`src/i18n/en.ts`,
      `src/i18n/ru.ts`), ключи типизированы по английскому; переключатель в
      шапке, параметр `?lang=`, выбор в `localStorage`, обновление `<html lang>`.
      Переведены все панели, демо-оверлеи и сообщения об ошибках.
- [x] **Демо-режим** — `?demo=1`: видео камеры с CarsCounting-оверлеем из
      живого потока (обратная гомография по `geo_bind.ini`), автосценарий
      переключения слоёв выбросов, панель накопленных `totals_g`, запись
      ролика через `npm run demo:record`. `?demo=auburn` — две синхронные
      камеры одного перекрёстка рядом с общей картой, запись через
      `npm run demo:record:auburn`.

Подробности протокола: [`docs/protocol.md`](docs/protocol.md).
