import { Navigate, Route, Routes } from "react-router-dom";

import BidderPage from "@/pages/BidderPage";
import BuyerPage from "@/pages/BuyerPage";
import LandingPage from "@/pages/LandingPage";

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/buyer" element={<BuyerPage />} />
      <Route path="/bidder" element={<BidderPage />} />
      <Route path="/bidder/:contract" element={<BidderPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
