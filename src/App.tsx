import { getCurrentWindow } from "@tauri-apps/api/window";
import Terminal from "./components/Terminal";

const App = () => {
  const appWindow = getCurrentWindow();
  appWindow.setTheme("dark");

  return (
    <main className="bg-black h-screen w-screen overflow-hidden">
      <Terminal className="h-full w-full" />
    </main>
  );
};

export default App;
