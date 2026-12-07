import { useEffect, useRef, useState } from "react";
import AppSidebar from "@/components/AppSidebar";
import { supabase } from "@/integrations/supabase/client";
import { activeTenant, activeTenantId } from "@/data/tenant";
import { Menu } from "lucide-react";
import inhrLogo from "@/assets/inhr-logo-inovahr.png";
import DashboardPage from "@/components/DashboardPage";
import OKRsPage from "@/components/OKRsPage";
import InitiativesPage from "@/components/InitiativesPage";
import CheckInsPage from "@/components/CheckInsPage";
import TeamPage from "@/components/TeamPage";
import AlertsPage, { computeAlerts, loadDismissedAlerts, ALERTS_DISMISSED_EVENT } from "@/components/AlertsPage";
import LoginPage from "@/components/LoginPage";
import { objectives as defaultObjectives, users as defaultUsers, checkIns as defaultCheckIns } from "@/data/mockData";
import type { Objective } from "@/data/mockData";
import { toast } from "sonner";
import { loadTenantObjectives, replaceTenantObjectives, updateKRCurrent } from "@/lib/okrPersistence";
import {
  loadTenantInitiatives,
  upsertInitiative,
  deleteInitiative,
  seedInitiativesFromObjectives,
  type InitiativeWithContext,
} from "@/lib/initiativesPersistence";
import {
  loadTenantTeam,
  upsertTeamMember,
  deleteTeamMember,
  seedTeamFromMocks,
  type TeamMember,
} from "@/lib/teamPersistence";
import {
  loadTenantCheckIns,
  upsertCheckIn,
  deleteCheckIn,
  seedCheckInsFromMocks,
  loadTenantSchedules,
  upsertSchedule,
  type CheckInRecord,
  type CheckInSchedule,
} from "@/lib/checkInsPersistence";
import { logChange } from "@/lib/changeLogPersistence";

const DEMO_TENANTS = new Set<string>(["quimetal"]);

const Index = () => {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [currentPage, setCurrentPage] = useState("dashboard");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [objectives, setObjectives] = useState<Objective[]>(defaultObjectives);
  const [loadedObjectives, setLoadedObjectives] = useState(false);
  const [initiatives, setInitiatives] = useState<InitiativeWithContext[]>([]);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [checkIns, setCheckIns] = useState<CheckInRecord[]>([]);
  const [schedules, setSchedules] = useState<CheckInSchedule[]>([]);
  const [currentUser, setCurrentUser] = useState<{ id: string | null; name: string }>({ id: null, name: "Yo" });
  const [isAdmin, setIsAdmin] = useState(false);
  const isDemoTenant = DEMO_TENANTS.has(activeTenantId);
  // Alerts view is disabled for this tenant.
  const alertsEnabled = true;
  const [dismissedAlerts, setDismissedAlerts] = useState<Set<string>>(() => loadDismissedAlerts());
  const skipNextPersist = useRef(false);

  useEffect(() => {
    const refresh = () => setDismissedAlerts(loadDismissedAlerts());
    window.addEventListener(ALERTS_DISMISSED_EVENT, refresh);
    return () => window.removeEventListener(ALERTS_DISMISSED_EVENT, refresh);
  }, []);

  // Hydrate session from Supabase for real-auth tenants.
  useEffect(() => {
    if (isDemoTenant) return;
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      setIsLoggedIn(!!session);
    });
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) setIsLoggedIn(true);
    });
    return () => sub.subscription.unsubscribe();
  }, [isDemoTenant]);

  useEffect(() => {
    if (!isLoggedIn) return;
    let cancelled = false;

    const hydrate = async () => {
      setLoadedObjectives(false);
      try {
        const stored = await loadTenantObjectives(activeTenantId);
        if (cancelled) return;

        let activeObjectives = stored;
        if (stored.length) {
          skipNextPersist.current = true;
          setObjectives(stored);
        } else if (defaultObjectives.length) {
          await replaceTenantObjectives(activeTenantId, defaultObjectives);
          if (!cancelled) setObjectives(defaultObjectives);
          activeObjectives = defaultObjectives;
        } else {
          setObjectives([]);
          activeObjectives = [];
        }

        // Initiatives: load from table, seed from mocks on first run.
        const storedInis = await loadTenantInitiatives(activeTenantId);
        if (cancelled) return;
        if (storedInis.length) {
          setInitiatives(storedInis);
        } else {
          const seeded = await seedInitiativesFromObjectives(activeTenantId, activeObjectives);
          if (!cancelled) setInitiatives(seeded);
        }

        // Team: load from table, seed from mocks on first run.
        const storedTeam = await loadTenantTeam(activeTenantId);
        if (cancelled) return;
        if (storedTeam.length) {
          setTeam(storedTeam);
        } else if (defaultUsers.length) {
          const seededTeam = await seedTeamFromMocks(activeTenantId, defaultUsers);
          if (!cancelled) setTeam(seededTeam);
        }

        // Check-ins: load from table, seed from mocks on first run.
        const storedCheckIns = await loadTenantCheckIns(activeTenantId);
        if (cancelled) return;
        if (storedCheckIns.length) {
          setCheckIns(storedCheckIns);
        } else if (defaultCheckIns.length) {
          const seededCI = await seedCheckInsFromMocks(activeTenantId, defaultCheckIns);
          if (!cancelled) setCheckIns(seededCI);
        }

        // Schedules
        const storedSchedules = await loadTenantSchedules(activeTenantId);
        if (!cancelled) setSchedules(storedSchedules);

        // Resolve current user + admin role.
        if (isDemoTenant) {
          setCurrentUser({ id: null, name: "Administrador demo" });
          setIsAdmin(true);
        } else {
          const { data: sessionData } = await supabase.auth.getSession();
          const user = sessionData.session?.user;
          if (user) {
            const name = (user.user_metadata?.full_name as string)
              || (user.user_metadata?.name as string)
              || user.email
              || "Usuario";
            setCurrentUser({ id: user.id, name });
            const { data: adminCheck } = await (supabase as any).rpc("is_tenant_admin", { _tenant_id: activeTenantId });
            if (!cancelled) setIsAdmin(!!adminCheck);
          }
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : "No se pudieron cargar los datos";
        toast.error(msg);
      } finally {
        if (!cancelled) setLoadedObjectives(true);
      }
    };

    hydrate();
    return () => { cancelled = true; };
  }, [isLoggedIn]);

  useEffect(() => {
    if (!isLoggedIn || !loadedObjectives) return;
    if (skipNextPersist.current) {
      skipNextPersist.current = false;
      return;
    }

    const timer = window.setTimeout(() => {
      replaceTenantObjectives(activeTenantId, objectives).catch((error) => {
        const msg = error instanceof Error ? error.message : "No se pudieron guardar los OKRs";
        toast.error(msg);
      });
    }, 400);

    return () => window.clearTimeout(timer);
  }, [objectives, isLoggedIn, loadedObjectives]);

  const handleInitiativeUpsert = async (ini: InitiativeWithContext) => {
    await upsertInitiative(activeTenantId, ini);
    setInitiatives((prev) => {
      const idx = prev.findIndex((i) => i.id === ini.id);
      if (idx === -1) return [...prev, ini];
      const next = [...prev];
      next[idx] = ini;
      return next;
    });
  };

  const handleInitiativeDelete = async (id: string) => {
    await deleteInitiative(activeTenantId, id);
    setInitiatives((prev) => prev.filter((i) => i.id !== id));
  };

  const handleTeamUpsert = async (m: TeamMember) => {
    await upsertTeamMember(activeTenantId, m);
    setTeam((prev) => {
      const idx = prev.findIndex((p) => p.id === m.id);
      if (idx === -1) return [...prev, m].sort((a, b) => a.name.localeCompare(b.name));
      const next = [...prev];
      next[idx] = m;
      return next;
    });
  };

  const handleTeamDelete = async (id: string) => {
    await deleteTeamMember(activeTenantId, id);
    setTeam((prev) => prev.filter((m) => m.id !== id));
  };

  const handleCheckInUpsert = async (ci: CheckInRecord) => {
    const enriched: CheckInRecord = { ...ci, authorUserId: ci.authorUserId ?? currentUser.id, authorName: ci.authorName || currentUser.name };
    await upsertCheckIn(activeTenantId, enriched);
    setCheckIns((prev) => {
      const idx = prev.findIndex((c) => c.id === enriched.id);
      if (idx === -1) return [enriched, ...prev];
      const next = [...prev]; next[idx] = enriched; return next;
    });
  };

  const handleCheckInDelete = async (id: string) => {
    await deleteCheckIn(activeTenantId, id);
    setCheckIns((prev) => prev.filter((c) => c.id !== id));
  };

  const handleScheduleUpsert = async (s: CheckInSchedule) => {
    await upsertSchedule(activeTenantId, s);
    setSchedules((prev) => {
      const idx = prev.findIndex((p) => p.id === s.id);
      if (idx === -1) return [...prev, s];
      const next = [...prev]; next[idx] = s; return next;
    });
  };

  const handleUpdateKR = async (objectiveId: string, krId: string, current: number) => {
    const updated = await updateKRCurrent(activeTenantId, objectiveId, krId, current);
    if (!updated) return;
    setObjectives((prev) => prev.map((o) => (o.id === objectiveId ? updated : o)));
  };

  const handleDeleteObjective = async (objectiveId: string) => {
    const target = objectives.find((o) => o.id === objectiveId);
    if (!target) return;

    // Delete associated initiatives first.
    const relatedInis = initiatives.filter((i) => i.objectiveId === objectiveId);
    for (const ini of relatedInis) {
      await deleteInitiative(activeTenantId, ini.id);
    }

    // Delete the objective (and its embedded KRs) from persistence.
    await replaceTenantObjectives(
      activeTenantId,
      objectives.filter((o) => o.id !== objectiveId)
    );

    // Register the change in the audit log.
    await logChange({
      tenantId: activeTenantId,
      action: "delete",
      entityType: "objective",
      entityId: objectiveId,
      entityTitle: target.title,
      details: {
        area: target.area,
        owner: target.owner,
        keyResultsCount: target.keyResults?.length ?? 0,
        initiativesDeleted: relatedInis.length,
      },
      actorUserId: currentUser.id,
      actorName: currentUser.name,
    });

    skipNextPersist.current = true;
    setObjectives((prev) => prev.filter((o) => o.id !== objectiveId));
    setInitiatives((prev) => prev.filter((i) => i.objectiveId !== objectiveId));
    toast.success("OKR eliminado", {
      description: `Se eliminó "${target.title}" y ${relatedInis.length} iniciativa(s).`,
    });
  };



  const renderPage = () => {
    if (!loadedObjectives) {
      return <div className="text-sm text-muted-foreground">Cargando datos...</div>;
    }

    switch (currentPage) {
      case "okrs":
        return <OKRsPage objectives={objectives} setObjectives={setObjectives} team={team} checkIns={checkIns} isAdmin={isAdmin} onDeleteObjective={handleDeleteObjective} />;
      case "dashboard":
        return <DashboardPage objectives={objectives} initiatives={initiatives} checkIns={checkIns} />;
      case "initiatives":
        return (
          <InitiativesPage
            objectives={objectives}
            initiatives={initiatives}
            team={team}
            onUpsert={handleInitiativeUpsert}
            onDelete={handleInitiativeDelete}
          />
        );
      case "checkins":
        return (
          <CheckInsPage
            objectives={objectives}
            initiatives={initiatives}
            team={team}
            checkIns={checkIns}
            isAdmin={isAdmin}
            currentUserName={currentUser.name}
            currentUserId={currentUser.id}
            onUpsert={handleCheckInUpsert}
            onDelete={handleCheckInDelete}
            schedules={schedules}
            onScheduleUpsert={handleScheduleUpsert}
            onInitiativeUpsert={handleInitiativeUpsert}
            onUpdateKR={handleUpdateKR}
          />
        );
      case "team":
        return <TeamPage team={team} onUpsert={handleTeamUpsert} onDelete={handleTeamDelete} />;
      case "alerts":
        if (!alertsEnabled) {
          return <DashboardPage objectives={objectives} initiatives={initiatives} checkIns={checkIns} />;
        }
        return (
          <AlertsPage
            objectives={objectives}
            initiatives={initiatives}
            checkIns={checkIns}
            schedules={schedules}
            onNavigate={setCurrentPage}
          />
        );
      default:
        return <DashboardPage objectives={objectives} initiatives={initiatives} checkIns={checkIns} />;
    }
  };

  const handleLoadDemo = () => {
    toast.success("Entorno demo cargado", { description: "Datos mock de empresa pequeña (10 usuarios, 5 OKRs)" });
  };

  const handleResetDemo = () => {
    setCurrentPage("dashboard");
    toast.info("Demo reiniciado", { description: "Todos los datos fueron restablecidos" });
  };

  const handleLogout = async () => {
    if (!isDemoTenant) {
      await supabase.auth.signOut();
    }
    setIsLoggedIn(false);
    setCurrentPage("dashboard");
    setLoadedObjectives(false);
    toast.info("Sesión cerrada");
  };

  if (!isLoggedIn) {
    return <LoginPage onLogin={() => setIsLoggedIn(true)} />;
  }

  const alertsCount = alertsEnabled && loadedObjectives
    ? computeAlerts(objectives, initiatives, checkIns, schedules).filter((a) => !dismissedAlerts.has(a.id)).length
    : 0;

  return (
    <div className="flex h-dvh overflow-hidden bg-background relative">
      {/* Mobile top bar with menu button */}
      <header className="md:hidden fixed top-0 inset-x-0 z-20 h-12 pt-[env(safe-area-inset-top)] box-content flex items-center gap-2 px-2 bg-background/90 backdrop-blur border-b border-border">
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Abrir menú"
          className="w-11 h-11 flex items-center justify-center rounded-lg text-foreground hover:bg-muted transition-colors"
        >
          <Menu className="w-5 h-5" />
        </button>
        <span className="text-sm font-semibold text-foreground truncate pr-24">{activeTenant.company_name}</span>
      </header>
      {mobileMenuOpen && (
        <button
          type="button"
          aria-label="Cerrar menú"
          onClick={() => setMobileMenuOpen(false)}
          className="md:hidden fixed inset-0 z-40 bg-black/40"
        />
      )}
      <AppSidebar
        mobileOpen={mobileMenuOpen}
        onMobileClose={() => setMobileMenuOpen(false)}
        currentPage={currentPage}
        onNavigate={setCurrentPage}
        onLoadDemo={handleLoadDemo}
        onResetDemo={handleResetDemo}
        onLogout={handleLogout}
        alertsCount={alertsCount}
        showAlerts={alertsEnabled}
      />
      <a
        href="https://www.inovahr.com"
        target="_blank"
        rel="noopener noreferrer"
        className="fixed top-[calc(env(safe-area-inset-top)+0.5rem)] right-3 sm:top-3 sm:right-4 z-30 flex items-center justify-center px-2 py-1 rounded-lg bg-white/70 backdrop-blur-sm border border-white/40 shadow-sm hover:bg-white/90 transition-colors"
      >
        <img
          src={inhrLogo}
          alt="InHR — Powered by InovaHR"
          className="w-auto object-contain h-6 sm:h-8 md:h-10"
        />
      </a>
      <main className="flex-1 min-w-0 h-dvh overflow-y-auto overflow-x-hidden p-4 pt-[calc(env(safe-area-inset-top)+4rem)] pb-[calc(env(safe-area-inset-bottom)+1.5rem)] md:p-8 md:pt-20">
        {renderPage()}
      </main>
    </div>
  );
};

export default Index;
