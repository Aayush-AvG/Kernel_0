import AppShell from "@/components/app-shell";
import CreateIncidentForm from "@/components/location/create-incident-form";

export const metadata = { title: "Register incident" };

export default function NewIncidentPage() {
  return <AppShell><div className="k0-page"><CreateIncidentForm /></div></AppShell>;
}
