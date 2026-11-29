import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/hooks/use-toast";
import { Plus, Pencil, Trash2, Package, Sparkles } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { uploadStoreAsset } from "@/lib/imageUpload";
import { ImageIcon, Upload } from "lucide-react";
import { parseProductDescription, formatProductDescription } from "@/utils/stock";
import ImageUploader from "@/components/admin/ImageUploader";
import { getManagedStoreIds } from "@/lib/managerStores";

interface ProductForm {
  name: string;
  description: string;
  price: string;
  category: string;
  in_stock: boolean;
  image_url: string;
  stock_qty: string;
  stock_unlimited: boolean;
}

const emptyForm: ProductForm = { 
  name: "", 
  description: "", 
  price: "", 
  category: "", 
  in_stock: true, 
  image_url: "",
  stock_qty: "",
  stock_unlimited: true
};

export default function ProductManager() {
  const queryClient = useQueryClient();
  const { user, isAdmin } = useAuth();
  const [selectedStoreId, setSelectedStoreId] = useState<string>("");
  const [form, setForm] = useState<ProductForm>(emptyForm);
  const [editId, setEditId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [aiOptimizing, setAiOptimizing] = useState(false);

  const handleOptimizeWithAi = async () => {
    if (!form.name.trim()) {
      toast({
        title: "Nome obrigatório",
        description: "Digite o nome do prato antes de pedir a otimização com IA.",
        variant: "destructive",
      });
      return;
    }

    setAiOptimizing(true);
    try {
      const { data: sess } = await supabase.auth.getSession();
      const res = await fetch("/api/ai/optimize-dish", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sess.session?.access_token ?? ""}`,
        },
        body: JSON.stringify({
          name: form.name.trim(),
          description: form.description.trim(),
          category: form.category.trim() || "Geral",
          price: parseFloat(form.price) || 0,
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Falha ao consultar assistente de IA.");
      }

      if (json.data) {
        const { enhancedName, enhancedDescription, dietaryTags, upsellSuggestion } = json.data;
        const tagsFormatted = dietaryTags && dietaryTags.length > 0 ? `\n\nTags: ${dietaryTags.join(", ")}` : "";
        const upsellFormatted = upsellSuggestion ? `\nSugestão: ${upsellSuggestion}` : "";

        setForm((prev) => ({
          ...prev,
          name: enhancedName || prev.name,
          description: `${enhancedDescription || prev.description}${tagsFormatted}${upsellFormatted}`,
        }));

        toast({
          title: "Prato otimizado com IA!",
          description: "Nome e descrição profissional atualizados via servidor seguro.",
        });
      }
    } catch (err: any) {
      toast({
        title: "Aviso de IA",
        description: err.message || "Não foi possível conectar ao servidor de IA.",
        variant: "destructive",
      });
    } finally {
      setAiOptimizing(false);
    }
  };

  // Admin status comes from the database role, never from a hardcoded email list.
  const effectivelyAdmin = isAdmin;


  const { data: stores = [] } = useQuery({
    queryKey: ["stores-scoped", effectivelyAdmin, user?.id, user?.email],
    queryFn: async () => {
      if (effectivelyAdmin) {
        const { data, error } = await supabase.from("stores").select("*").order("name");
        if (error) throw error;
        return data;
      }
      const ids = await getManagedStoreIds(user!.id, user?.email);
      if (ids.length === 0) return [];
      const { data, error = null } = await supabase.from("stores").select("*").in("id", ids).order("name");
      if (error) throw error;
      return data;
    },
    enabled: !!user,
  });

  // Auto-select first store if none selected
  useEffect(() => {
    if (stores && stores.length > 0 && !selectedStoreId) {
      setSelectedStoreId(stores[0].id);
    }
  }, [stores, selectedStoreId]);

  const { data: products = [], isLoading } = useQuery({
    queryKey: ["products", selectedStoreId],
    queryFn: async () => {
      if (!selectedStoreId) return [];
      const { data, error } = await supabase.from("products").select("*").eq("store_id", selectedStoreId).order("name");
      if (error) throw error;
      return data;
    },
    enabled: !!selectedStoreId,
  });

  const selectedStore = stores.find((s) => s.id === selectedStoreId);

  useEffect(() => {
    if (!selectedStoreId || !selectedStore) return;
    const storeNameLower = selectedStore.name.toLowerCase();
    const isEmporio = storeNameLower.includes("empório") || storeNameLower.includes("emporio");

    if (isEmporio && !isLoading && products.length < 6) {
      const dishes = [
        {
          store_id: selectedStoreId,
          name: "Moqueca de Peixe e Camarão à Moda do Empório",
          description: "Peixe fresco da costa angolana com camarão, leite de coco, azeite de dendê, acompanhado de pirão e arroz branco. [STOCK:unlimited]",
          price: 22500,
          category: "Pratos Principais",
          image_url: "https://images.unsplash.com/photo-1534422298391-e4f8c172dddb?w=800&auto=format&fit=crop&q=80",
          in_stock: true,
        },
        {
          store_id: selectedStoreId,
          name: "Bife à Portuguesa com Ovo a Cavalo",
          description: "Bife de lombo tenro salteado em molho de alho e vinho, servido com batatas fritas e ovo a cavalo. [STOCK:unlimited]",
          price: 18000,
          category: "Carnes",
          image_url: "https://images.unsplash.com/photo-1600891964092-4316c288032e?w=800&auto=format&fit=crop&q=80",
          in_stock: true,
        },
        {
          store_id: selectedStoreId,
          name: "Caldeirada de Cabrito Tradicional",
          description: "Cabrito tenro estufado lentamente com batatas, pimentos e aromáticas regionais. [STOCK:unlimited]",
          price: 16500,
          category: "Pratos Tradicionais",
          image_url: "https://images.unsplash.com/photo-1544025162-d76694265947?w=800&auto=format&fit=crop&q=80",
          in_stock: true,
        },
        {
          store_id: selectedStoreId,
          name: "Arroz de Mariscos Especial Empório",
          description: "Arroz malandrinho de marisco variado com camarão, polvo, ameijoa e lagostim. [STOCK:unlimited]",
          price: 24900,
          category: "Especialidades do Chef",
          image_url: "https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?w=800&auto=format&fit=crop&q=80",
          in_stock: true,
        },
        {
          store_id: selectedStoreId,
          name: "Frango do Guia Grelhado na Brasa",
          description: "Frango do campo grelhado com piripiri da casa, batata frita estaladiça e salada mista. [STOCK:unlimited]",
          price: 9500,
          category: "Grelhados",
          image_url: "https://images.unsplash.com/photo-1598515214211-89d3c73ae83b?w=800&auto=format&fit=crop&q=80",
          in_stock: true,
        },
        {
          store_id: selectedStoreId,
          name: "Mousse de Manga e Fruta da Época",
          description: "Mousse cremosa de manga natural angolana com topping de maracujá fresco. [STOCK:unlimited]",
          price: 9000,
          category: "Sobremesas",
          image_url: "https://images.unsplash.com/photo-1551024709-8f23befc6f87?w=800&auto=format&fit=crop&q=80",
          in_stock: true,
        },
      ];

      const existingNames = new Set(products.map((p) => p.name.toLowerCase().trim()));
      const toInsert = dishes.filter((d) => !existingNames.has(d.name.toLowerCase().trim()));

      if (toInsert.length > 0) {
        supabase.from("products").insert(toInsert).then(({ error }) => {
          if (!error) {
            queryClient.invalidateQueries({ queryKey: ["products", selectedStoreId] });
            toast({
              title: "Cardápio do Empório Atualizado!",
              description: `${toInsert.length} novos pratos gourmet foram carregados com sucesso.`,
            });
          }
        });
      }
    }
  }, [selectedStoreId, selectedStore, products, isLoading, queryClient]);

  const [genIds, setGenIds] = useState<Set<string>>(new Set());
  const generatePhoto = async (id: string): Promise<boolean> => {
    setGenIds((s) => new Set(s).add(id));
    try {
      const { data, error } = await supabase.functions.invoke("generate-product-image", { body: { product_id: id } });
      if (error || data?.error) {
        let msg = data?.error || error?.message || "Falha ao gerar foto.";
        try { const b = await (error as any)?.context?.json?.(); if (b?.error) msg = b.error; } catch { /* */ }
        toast({ title: "Foto IA", description: msg, variant: "destructive" });
        return false;
      }
      queryClient.invalidateQueries({ queryKey: ["products"] });
      return true;
    } finally {
      setGenIds((s) => { const n = new Set(s); n.delete(id); return n; });
    }
  };
  const generateAll = async () => {
    let ok = 0;
    for (const p of products as any[]) {
      if (!(await generatePhoto(p.id))) break;
      ok++;
    }
    toast({ title: "Fotos IA", description: `${ok} de ${products.length} fotos geradas.` });
  };

  const seedEmporioDishes = async () => {
    if (!selectedStoreId) return;
    const dishes = [
      {
        store_id: selectedStoreId,
        name: "Moqueca de Peixe e Camarão à Moda do Empório",
        description: "Peixe fresco da costa angolana com camarão, leite de coco, azeite de dendê, acompanhado de pirão e arroz branco.",
        price: 22500,
        category: "Pratos Principais",
        image_url: "https://images.unsplash.com/photo-1534422298391-e4f8c172dddb?w=800&auto=format&fit=crop&q=80",
        in_stock: true,
      },
      {
        store_id: selectedStoreId,
        name: "Bife à Portuguesa com Ovo a Cavalo",
        description: "Bife de lombo tenro salteado em molho de alho e vinho, servido com batatas fritas e ovo a cavalo.",
        price: 18000,
        category: "Carnes",
        image_url: "https://images.unsplash.com/photo-1600891964092-4316c288032e?w=800&auto=format&fit=crop&q=80",
        in_stock: true,
      },
      {
        store_id: selectedStoreId,
        name: "Caldeirada de Cabrito Tradicional",
        description: "Cabrito tenro estufado lentamente com batatas, pimentos e aromáticas regionais.",
        price: 16500,
        category: "Pratos Tradicionais",
        image_url: "https://images.unsplash.com/photo-1544025162-d76694265947?w=800&auto=format&fit=crop&q=80",
        in_stock: true,
      },
      {
        store_id: selectedStoreId,
        name: "Arroz de Mariscos Especial Empório",
        description: "Arroz malandrinho de marisco variado com camarão, polvo, ameijoa e lagostim.",
        price: 24900,
        category: "Especialidades do Chef",
        image_url: "https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?w=800&auto=format&fit=crop&q=80",
        in_stock: true,
      },
      {
        store_id: selectedStoreId,
        name: "Frango do Guia Grelhado na Brasa",
        description: "Frango do campo grelhado com piripiri da casa, batata frita estaladiça e salada mista.",
        price: 9500,
        category: "Grelhados",
        image_url: "https://images.unsplash.com/photo-1598515214211-89d3c73ae83b?w=800&auto=format&fit=crop&q=80",
        in_stock: true,
      },
      {
        store_id: selectedStoreId,
        name: "Mousse de Manga e Fruta da Época",
        description: "Mousse cremosa de manga natural angolana com topping de maracujá fresco.",
        price: 9000,
        category: "Sobremesas",
        image_url: "https://images.unsplash.com/photo-1551024709-8f23befc6f87?w=800&auto=format&fit=crop&q=80",
        in_stock: true,
      },
    ];

    try {
      const { error } = await supabase.from("products").insert(dishes);
      if (error) throw error;
      queryClient.invalidateQueries({ queryKey: ["products", selectedStoreId] });
      toast({
        title: "6 Pratos Gourmet Adicionados!",
        description: "Os 6 pratos com fotos e preços foram registados na loja com sucesso.",
      });
    } catch (err: any) {
      toast({
        title: "Erro ao inserir pratos",
        description: err.message || "Falha na inserção dos produtos.",
        variant: "destructive",
      });
    }
  };

  const upsertMutation = useMutation({
    mutationFn: async (data: ProductForm & { id?: string }) => {
      if (!selectedStoreId) throw new Error("Selecione uma loja primeiro.");
      if (!isAdmin && !stores.some((s) => s.id === selectedStoreId)) {
        throw new Error("Acesso negado: Não tem permissão para gerir produtos nesta loja.");
      }

      const parsedQty = data.stock_unlimited ? null : parseInt(data.stock_qty || "0", 10);
      const combinedDescription = formatProductDescription(data.description, parsedQty);
      
      // If limited stock and quantity is 0 or less, auto-set in_stock = false
      const calculatedInStock = data.stock_unlimited ? data.in_stock : (parsedQty !== null && parsedQty > 0 ? data.in_stock : false);

      const payload = {
        name: data.name,
        description: combinedDescription || null,
        price: parseFloat(data.price),
        category: data.category || null,
        in_stock: calculatedInStock,
        image_url: data.image_url || null,
        store_id: selectedStoreId,
      };
      if (data.id) {
        const { error } = await supabase.from("products").update(payload).eq("id", data.id).eq("store_id", selectedStoreId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("products").insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["products", selectedStoreId] });
      setForm(emptyForm);
      setEditId(null);
      setDialogOpen(false);
      toast({ title: editId ? "Produto atualizado" : "Produto adicionado" });
    },
    onError: (e: Error) => toast({ title: "Erro", description: e.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!isAdmin && !stores.some((s) => s.id === selectedStoreId)) {
        throw new Error("Acesso negado: Não tem permissão para eliminar produtos desta loja.");
      }
      const { error } = await supabase.from("products").delete().eq("id", id).eq("store_id", selectedStoreId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["products", selectedStoreId] });
      toast({ title: "Produto removido" });
    },
    onError: (e: Error) => toast({ title: "Erro", description: e.message, variant: "destructive" }),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStoreId) return;
    if (!isAdmin && !stores.some((s) => s.id === selectedStoreId)) {
      toast({
        title: "Acesso Negado",
        description: "A sua conta de gestor não tem permissão para aceder a esta loja.",
        variant: "destructive",
      });
      return;
    }
    upsertMutation.mutate({ ...form, id: editId ?? undefined });
  };

  const openEdit = (product: typeof products[0]) => {
    const { cleanDescription, stockQty } = parseProductDescription(product.description);
    setForm({
      name: product.name,
      description: cleanDescription,
      price: String(product.price),
      category: product.category || "",
      in_stock: product.in_stock,
      image_url: product.image_url || "",
      stock_qty: stockQty !== null ? String(stockQty) : "",
      stock_unlimited: stockQty === null,
    });
    setEditId(product.id);
    setDialogOpen(true);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast({ title: "Imagem muito grande", description: "Máx. 5MB", variant: "destructive" });
      return;
    }
    setUploading(true);
    try {
      const url = await uploadStoreAsset(file, "products", selectedStoreId);
      setForm((f) => ({ ...f, image_url: url }));
      toast({ title: "Imagem carregada" });
    } catch (err) {
      toast({ title: "Erro no upload", description: (err as Error).message, variant: "destructive" });
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <h2 className="text-2xl font-bold tracking-tight">Produtos</h2>
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <Select value={selectedStoreId} onValueChange={setSelectedStoreId}>
            <SelectTrigger className="w-full sm:w-[220px]">
              <SelectValue placeholder="Selecione uma loja" />
            </SelectTrigger>
            <SelectContent>
              {stores.map((s) => (
                <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {selectedStoreId && (
            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
              <DialogTrigger asChild>
                <Button onClick={() => { setForm(emptyForm); setEditId(null); }} className="gap-2 shrink-0">
                  <Plus className="h-4 w-4" /> Adicionar
                </Button>
              </DialogTrigger>              <DialogContent className="sm:max-w-[450px]">
                <DialogHeader>
                  <DialogTitle>{editId ? "Editar Produto" : "Novo Produto"}</DialogTitle>
                </DialogHeader>
                <form onSubmit={handleSubmit} className="space-y-4 max-h-[80vh] overflow-y-auto pr-1">
                  <div className="space-y-1">
                    <Label htmlFor="product-name">Nome do produto</Label>
                    <Input id="product-name" placeholder="Nome do produto" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="product-desc">Descrição (opcional)</Label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={handleOptimizeWithAi}
                        disabled={aiOptimizing || !form.name.trim()}
                        className="h-7 text-xs text-primary gap-1 px-2"
                      >
                        <Sparkles className={`h-3 w-3 ${aiOptimizing ? "animate-spin text-amber-500" : ""}`} />
                        <span>{aiOptimizing ? "Aprimorando..." : "Melhorar com IA"}</span>
                      </Button>
                    </div>
                    <Textarea id="product-desc" placeholder="Descrição do produto" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <Label htmlFor="product-price">Preço ({selectedStore?.currency || ""})</Label>
                      <Input id="product-price" type="number" step="0.01" min="0" placeholder="0.00" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} required />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="product-cat">Categoria</Label>
                      <Input id="product-cat" placeholder="Ex: Bebidas" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
                    </div>
                  </div>

                  {/* Stock Management Fields */}
                  <div className="space-y-2.5 border-t pt-3.5">
                    <Label className="font-semibold text-xs text-slate-700 uppercase tracking-wider">Gestão de Inventário / Stock</Label>
                    <div className="flex items-center gap-5 py-1">
                      <label className="flex items-center gap-2 cursor-pointer text-sm">
                        <input 
                          type="radio" 
                          name="stock_unlimited" 
                          checked={form.stock_unlimited} 
                          onChange={() => setForm({ ...form, stock_unlimited: true, stock_qty: "" })}
                          className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                        />
                        <span>Ilimitado (Sempre disponível)</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer text-sm">
                        <input 
                          type="radio" 
                          name="stock_unlimited" 
                          checked={!form.stock_unlimited} 
                          onChange={() => setForm({ ...form, stock_unlimited: false })}
                          className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                        />
                        <span>Limitado</span>
                      </label>
                    </div>
                    {!form.stock_unlimited && (
                      <div className="space-y-1 bg-slate-50 p-2.5 rounded-lg border border-slate-100 animate-in fade-in slide-in-from-top-1 duration-150">
                        <Label htmlFor="product-stock-qty" className="text-xs font-medium text-slate-600">Quantidade em Stock</Label>
                        <Input 
                          id="product-stock-qty"
                          type="number" 
                          min="0" 
                          placeholder="Ex: 25" 
                          value={form.stock_qty} 
                          onChange={(e) => setForm({ ...form, stock_qty: e.target.value })}
                          required={!form.stock_unlimited}
                        />
                      </div>
                    )}
                  </div>

                  <ImageUploader
                    label="Imagem do produto (escolher do disco rígido)"
                    description="Selecione uma fotografia no seu computador ou arraste para aqui."
                    value={form.image_url}
                    onChange={(url) => setForm((f) => ({ ...f, image_url: url }))}
                    folder="products"
                    storeId={selectedStoreId}
                  />

                  <div className="flex items-center gap-3 border-t pt-3">
                    <Switch checked={form.in_stock} onCheckedChange={(v) => setForm({ ...form, in_stock: v })} />
                    <Label className="cursor-pointer">Ativo / Disponível para venda</Label>
                  </div>
                  <Button type="submit" className="w-full" disabled={upsertMutation.isPending || uploading}>
                    {uploading ? <><Upload className="h-4 w-4 mr-2 animate-pulse" /> A carregar...</> : upsertMutation.isPending ? "A guardar..." : editId ? "Atualizar" : "Adicionar Produto"}
                  </Button>
                </form>
              </DialogContent>
            </Dialog>
          )}
        </div>
      </div>

      {!selectedStoreId ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Package className="h-12 w-12 text-muted-foreground mb-4" />
            <p className="text-muted-foreground">Selecione uma loja para gerir os produtos.</p>
          </CardContent>
        </Card>
      ) : isLoading ? (
        <div className="animate-pulse space-y-2">
          {[1, 2, 3].map((i) => <div key={i} className="h-12 bg-muted rounded" />)}
        </div>
      ) : products.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-12 space-y-3">
            <Package className="h-12 w-12 text-muted-foreground" />
            <p className="text-muted-foreground font-medium">Nenhum produto nesta loja.</p>
            <Button size="sm" onClick={seedEmporioDishes} className="gap-2 bg-amber-600 hover:bg-amber-700 text-white mt-2">
              <Sparkles className="h-4 w-4" /> Adicionar 6 Pratos do Empório (Gourmet)
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="rounded-lg border bg-card overflow-x-auto">
          <div className="flex justify-end p-2 border-b gap-2">
            <Button size="sm" variant="outline" className="gap-1 border-amber-500/50 hover:bg-amber-50 text-amber-900 font-medium" onClick={seedEmporioDishes}>
              <Sparkles className="h-4 w-4 text-amber-600" /> + Inserir 6 Pratos do Empório (Gourmet)
            </Button>
            <Button size="sm" variant="outline" className="gap-1" disabled={genIds.size > 0} onClick={generateAll}>
              <Sparkles className="h-4 w-4" /> {genIds.size > 0 ? "A gerar fotos..." : "Gerar fotos IA para todos"}
            </Button>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Foto</TableHead>
                <TableHead>Nome</TableHead>
                <TableHead>Preço</TableHead>
                <TableHead>Categoria</TableHead>
                <TableHead>Stock</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {products.map((p) => {
                const { stockQty } = parseProductDescription(p.description);
                return (
                  <TableRow key={p.id}>
                    <TableCell>
                      {p.image_url ? (
                        <img src={p.image_url} alt={p.name} loading="lazy" className={`h-12 w-12 rounded-md object-cover ${genIds.has(p.id) ? "blur-sm" : ""}`} />
                      ) : (
                        <div className={`h-12 w-12 rounded-md bg-muted ${genIds.has(p.id) ? "animate-pulse" : ""}`} />
                      )}
                    </TableCell>
                    <TableCell className="font-medium">{p.name}</TableCell>
                    <TableCell>{Number(p.price).toFixed(2)} {selectedStore?.currency}</TableCell>
                    <TableCell>{p.category || "—"}</TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-0.5">
                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium w-fit ${p.in_stock ? "bg-secondary/20 text-secondary" : "bg-destructive/20 text-destructive"}`}>
                          {p.in_stock ? "Disponível" : "Esgotado"}
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          {stockQty !== null ? `Qtd: ${stockQty}` : "Ilimitado"}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon" title="Gerar foto com IA" disabled={genIds.has(p.id)} onClick={() => generatePhoto(p.id)}><Sparkles className={`h-4 w-4 ${genIds.has(p.id) ? "animate-spin" : ""}`} /></Button>
                        <Button variant="ghost" size="icon" onClick={() => openEdit(p)}><Pencil className="h-4 w-4" /></Button>
                        <Button variant="ghost" size="icon" className="text-destructive" onClick={() => deleteMutation.mutate(p.id)}><Trash2 className="h-4 w-4" /></Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
