import { useState } from "react";
import { NavBar } from "./components/NavBar";
import { Today } from "./pages/Today";
import { Library } from "./pages/Library";
import { History } from "./pages/History";
import { Settings } from "./pages/Settings";
import "./styles.css";

function App() {
  const [tab, setTab] = useState("dashboard");

  const renderPage = () => {
    switch (tab) {
      case "dashboard": return <Today onNavigate={setTab} />;
      case "library": return <Library />;
      case "history": return <History />;
      case "settings": return <Settings />;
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
