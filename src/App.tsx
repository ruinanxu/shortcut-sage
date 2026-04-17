import { useState } from "react";
import { NavBar } from "./components/NavBar";
import { Dashboard } from "./pages/Dashboard";
import "./styles.css";

const Placeholder = ({ name }: { name: string }) => (
  <div className="page dim">{name} — 即将推出</div>
);

function App() {
  const [tab, setTab] = useState("dashboard");

  const renderPage = () => {
    switch (tab) {
      case "dashboard": return <Dashboard />;
      case "library": return <Placeholder name="快捷键库" />;
      case "history": return <Placeholder name="历史图表" />;
      case "settings": return <Placeholder name="设置" />;
      default: return null;
    }
  };

  return (
    <div className="app">
      <NavBar active={tab} onChange={setTab} />
      {renderPage()}
    </div>
  );
}

export default App;
