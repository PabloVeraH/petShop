"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@clerk/nextjs";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { ClerkDevWarning } from "@/components/admin/ClerkDevWarning";
import { UsuariosCard } from "@/components/admin/UsuariosCard";
import { LicenciaCard } from "@/components/admin/LicenciaCard";
import { AuditoriaCard } from "@/components/admin/AuditoriaCard";
import { IAConfigSection } from "@/components/admin/IAConfigSection";
import { NegociosCard } from "@/components/admin/NegociosCard";
import { useContextoSucursales } from "@/hooks/useContextoSucursales";

type AdminRole = "systemAdmin" | "storeAdmin" | "storeWorker" | null;

type Store = {
  id: string;
  name: string;
  rut: string | null;
  email: string | null;
  phone: string | null;
  whatsapp_enabled: boolean;
  created_at: string;
  user_count: number;
  license_start_date: string | null;
  license_end_date: string | null;
  license_warning_days: number;
  openrouter_model: string | null;
};

export default function AdminPage() {
  const router = useRouter();
  const { userId, sessionClaims } = useAuth();
  const [activeSection, setActiveSection] = useState<"usuarios" | "licencia" | "auditoria" | "ia" | "negocios">("usuarios");
  const { data: ctxSucursales } = useContextoSucursales();
  const multiSucursal = !!ctxSucursales?.habilitado;
  const [role, setRole] = useState<AdminRole>(null);

  // Determine role
  useEffect(() => {
    if (!userId) return;

    const meta = sessionClaims?.publicMetadata as Record<string, unknown> | undefined;
    let userRole: AdminRole = null;

    if (meta?.systemAdmin) userRole = "systemAdmin";
    else if (meta?.storeAdmin) userRole = "storeAdmin";
    else if (meta?.storeWorker) userRole = "storeWorker";

    setRole(userRole);

    // Redirect if not authorized — only systemAdmin can access /admin
    if (userRole !== "systemAdmin") {
      router.replace("/pos");
    }
  }, [userId, sessionClaims, router]);

  const { data: stores = [], isLoading: storesLoading, isError: storesError } = useQuery<Store[]>({
    queryKey: ["admin-stores"],
    queryFn: () =>
      fetch("/api/admin/stores").then(async (r) => {
        if (!r.ok) throw new Error("Acceso denegado");
        return r.json();
      }),
    enabled: role === "systemAdmin",
  });

  // Redirect on API error (e.g., 403 from DB cross-verify catching stale JWT)
  useEffect(() => {
    if (storesError) {
      router.replace("/pos");
    }
  }, [storesError, router]);

  if (!userId || !role || storesLoading) {
    return (
      <div className="flex items-center justify-center h-screen bg-[#f8f6f1]">
        <p className="text-[#666]">Cargando...</p>
      </div>
    );
  }

  if (role !== "systemAdmin") {
    return null;
  }

  // Tienda activa del systemAdmin (con multi-sucursal la elige en el
  // selector); si no tiene, la primera (comportamiento anterior).
  const storeIdActivo = (sessionClaims?.publicMetadata as Record<string, unknown> | undefined)?.storeId;
  const store = stores?.find((s) => s.id === storeIdActivo) ?? stores?.[0];

  if (!store) {
    return (
      <div className="flex items-center justify-center h-screen bg-[#f8f6f1]">
        <p className="text-[#666]">Sin tienda asignada</p>
      </div>
    );
  }

  return (
    <AdminLayout
      role={role}
      activeSection={activeSection}
      onSectionChange={setActiveSection}
      mostrarNegocios={multiSucursal}
    >
      <ClerkDevWarning />
      {activeSection === "usuarios" && (
        <div>
          <h1 className="text-3xl font-bold text-[#1a5f3f] mb-6">Gestión de Usuarios</h1>
          <UsuariosCard store={store} role={role} />
        </div>
      )}

      {activeSection === "negocios" && role === "systemAdmin" && multiSucursal && (
        <div>
          <h1 className="text-3xl font-bold text-[#1a5f3f] mb-6">Negocios y Sucursales</h1>
          <NegociosCard />
        </div>
      )}

      {activeSection === "licencia" && role === "systemAdmin" && (
        <div>
          <h1 className="text-3xl font-bold text-[#1a5f3f] mb-6">Licencia y Acceso</h1>
          <LicenciaCard />
        </div>
      )}

      {activeSection === "auditoria" && (
        <div>
          <h1 className="text-3xl font-bold text-[#1a5f3f] mb-6">Auditoría del Sistema</h1>
          <AuditoriaCard role={role} />
        </div>
      )}

      {activeSection === "ia" && role === "systemAdmin" && stores && (
        <div>
          <h1 className="text-3xl font-bold text-[#1a5f3f] mb-6">Configuración de IA</h1>
          <IAConfigSection stores={stores} />
        </div>
      )}
    </AdminLayout>
  );
}
