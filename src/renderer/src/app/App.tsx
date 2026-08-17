import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Shell } from './Shell'
import { useApplyTheme, useApplyUi } from './theme'
import { TodayPage } from '../pages/today/TodayPage'
import { ProtocolsPage } from '../pages/protocols/ProtocolsPage'
import { EditorPage } from '../pages/editor/EditorPage'
import { ProtocolViewPage } from '../pages/view/ProtocolViewPage'
import { TasksPage } from '../pages/tasks/TasksPage'
import { PeoplePage } from '../pages/people/PeoplePage'
import { SearchPage } from '../pages/search/SearchPage'
import { LabelsPage } from '../pages/labels/LabelsPage'
import { ExportPage } from '../pages/export/ExportPage'
import { SettingsPage } from '../pages/settings/SettingsPage'
import { PrintPage } from '../pages/print/PrintPage'
import { SetupWizard } from '../pages/setup/SetupWizard'

/** Скрытое окно печати открывается сразу на своём маршруте. */
function isPrintWindow(): boolean {
  return window.location.hash.startsWith('#/print/')
}

export function App(): JSX.Element {
  // Документ печатается на белой бумаге при любой теме приложения и в своём
  // размере при любом масштабе интерфейса.
  useApplyTheme(isPrintWindow() ? 'light' : null)
  useApplyUi(isPrintWindow())

  return (
    <HashRouter>
      <Routes>
        {/* Лист для печати – без оболочки: ни колонок, ни шапки. */}
        <Route path="/print/:id" element={<PrintPage />} />
        {/* Мастер первого запуска – тоже во весь экран. */}
        <Route path="/setup" element={<SetupWizard />} />
        <Route element={<Shell />}>
          <Route path="/" element={<Navigate to="/today" replace />} />
          <Route path="/today" element={<TodayPage />} />
          <Route path="/protocols" element={<ProtocolsPage />} />
          <Route path="/protocols/new" element={<EditorPage />} />
          <Route path="/protocols/:id" element={<ProtocolViewPage />} />
          <Route path="/protocols/:id/edit" element={<EditorPage />} />
          <Route path="/tasks" element={<TasksPage />} />
          <Route path="/people" element={<PeoplePage />} />
          <Route path="/people/:id" element={<PeoplePage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/labels" element={<LabelsPage />} />
          <Route path="/export" element={<ExportPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/today" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  )
}
