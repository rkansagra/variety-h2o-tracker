import { Suspense, useEffect } from "react";
import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import { useSizeClass } from "./lib/ui";
import { lazyScreen } from "./lib/lazyScreen";
import { UserProvider } from "./UserProvider";
import { MenuProvider } from "./MenuProvider";
import { MainApp } from "./screens/MainApp";
import { UnlinkedSessionRedirect } from "./screens/UnlinkedSessionRedirect";

// The sign-in screens load only when opened: most visits start on the menu, signed in or not.
const Login = lazyScreen(() => import("./screens/Login"), "Login");
const ForgotPassword = lazyScreen(() => import("./screens/ForgotPassword"), "ForgotPassword");
const NoAccount = lazyScreen(() => import("./screens/NoAccount"), "NoAccount");

// App entry: providers and routes. MainApp owns everything under `/` (Home, `/menu`, `/location`,
// `/settings`, `/history`, `/admin`); the sign-in screens are their own routes here.

export default function RewardsApp() {
  const sizeClass = useSizeClass();
  useEffect(() => {
    document.documentElement.dataset.size = sizeClass;
  }, [sizeClass]);

  return (
    <UserProvider>
      <MenuProvider>
      <Router>
        <UnlinkedSessionRedirect />
        <Suspense fallback={null}>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/no-account" element={<NoAccount />} />
            <Route path="/*" element={<MainApp />} />
          </Routes>
        </Suspense>
      </Router>
      </MenuProvider>
    </UserProvider>
  );
}
