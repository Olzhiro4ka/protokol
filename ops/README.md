# Воспроизводимая проверка приложения

Docker-образ запускает Linux-версию Electron под виртуальным дисплеем Xvfb.
Он выполняет `npm run check` от непривилегированного пользователя. Тесты
работают с временными SQLite-базами. Tini запускает Xvfb и тесты как дочерние
процессы и обрабатывает их завершение. Установщики для пользователей собирает
GitHub Actions в окружениях Windows и macOS.

## Docker

```bash
docker build -t protokol-qa:local .
docker run --rm --shm-size=256m protokol-qa:local
```

Для точечного прогона поиска можно выполнить в том же образе
`npm exec -- vitest run tests/unit/searchLoad.test.ts`.
Тест печатает строку `search_load` с размером выборки и p95 в миллисекундах.
p95 — значение, в которое укладывается 95% измерений.

## Kubernetes

Используйте тестовый кластер, в котором доступен тот же Docker-образ. Например,
в kind загрузите его командой `kind load docker-image protokol-qa:local`.
В Colima с Docker и Kubernetes образ, собранный в контексте этого кластера,
уже доступен узлу. Манифест задаёт лимиты памяти, CPU и времени прогона.

```bash
kubectl apply -f ops/kubernetes/qa-job.yml
kubectl wait --for=create pod -l app=protokol-qa --timeout=2m
kubectl wait --for=condition=Ready pod -l app=protokol-qa --timeout=2m
kubectl logs -f job/protokol-qa
kubectl wait --for=condition=complete job/protokol-qa --timeout=15m
```

`kubectl get jobs` показывает результат. `kubectl describe job protokol-qa`
показывает условия и события, если задание завершилось ошибкой.
При наличии Metrics Server команда `kubectl top pod -l app=protokol-qa`
показывает CPU и память во время прогона. Для повторного запуска после просмотра
результата удалите задание командой `kubectl delete job protokol-qa`.

## Выпуск и поддержка

Каждая отправка изменений запускает проверки и сборку. Тег формата `v1.0.1`
дополнительно создаёт черновик GitHub Release с установщиками и `SHA256SUMS.txt`.
Перед публикацией сравните SHA-256, пройдите приёмку на целевых ОС и проверьте
версию в названии файлов. После обновления можно вернуться к предыдущему
установщику с копией базы, сделанной до обновления.

У локального приложения журнал `app.log` хранится в выбранной папке данных.
Отметка завершения работы позволяет обнаружить сбой при следующем запуске.
Обратная связь поступает в GitHub Issues. Воспроизводимая ошибка получает
регрессионный тест, а предложение — критерии приёмки в новой задаче.
