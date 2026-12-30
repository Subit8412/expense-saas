import { categories, createExpenseSchema, type ExpenseStatus, type ReceiptData } from "@repo/shared";
import { File } from "expo-file-system";
import { fetch as expoFetch } from "expo/fetch";
import * as ImagePicker from "expo-image-picker";
import { useCallback, useEffect, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { api, refresh, signIn, signOut } from "../api";

type Expense = {
  id: string; vendor: string; amountMinor: number; currency: string; spentOn: string;
  status: ExpenseStatus; category: (typeof categories)[number]; ocrStatus: string | null; ocrResult: ReceiptData | null;
};

const today = () => new Date().toLocaleDateString("en-CA");

function Button({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable style={s.button} onPress={onPress} accessibilityRole="button">
      <Text style={s.buttonText}>{title}</Text>
    </Pressable>
  );
}

export default function Home() {
  const [signedIn, setSignedIn] = useState<boolean>();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [vendor, setVendor] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("NPR"); const [category, setCategory] = useState<(typeof categories)[number]>("other");
  const [spentOn, setSpentOn] = useState(today);
  const [draftId, setDraftId] = useState<string>();
  const [items, setItems] = useState<Expense[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try { await action(); } catch (e) { setMessage((e as Error).message); }
    setBusy(false);
  }
  const load = useCallback(async () => {
    setItems((await api<{ items: Expense[] }>("/expenses")).items);
  }, []);

  useEffect(() => {
    refresh().then(setSignedIn).catch((e) => { setMessage(e.message); setSignedIn(false); });
  }, []);
  useEffect(() => {
    if (signedIn) load().catch((e) => setMessage(e.message));
  }, [signedIn, load]);

  // Fill the form from a draft, preferring what was read from the receipt.
  function edit(x: Expense) {
    const read = x.ocrResult;
    const unread = x.vendor === "New receipt";
    setDraftId(x.id); setCategory(x.category);
    setVendor(read?.vendor ?? (unread ? "" : x.vendor));
    setAmount(read?.amount?.toFixed(2) ?? (unread ? "" : (x.amountMinor / 100).toFixed(2)));
    setCurrency(read?.currency ?? x.currency);
    setSpentOn(read?.date ?? x.spentOn);
    setMessage(read ? "Check these details, then submit." : "Type the details, then submit.");
  }

  const scan = () => run(async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new Error("Allow camera access to photograph receipts.");
    const photo = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.4 });
    if (photo.canceled) return;
    setMessage("Reading receipt...");

    let draft = await api<Expense>("/expenses", "POST", { vendor: "New receipt", amountMinor: 1, currency, spentOn: today() });
    const file = new File(photo.assets[0].uri);
    const { url, key } = await api<{ url: string; key: string }>(`/expenses/${draft.id}/receipt-url`, "POST", { size: file.size });
    const res = await expoFetch(url, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: file });
    if (!res.ok) throw new Error("Photo upload failed. Try again.");
    draft = await api<Expense>(`/expenses/${draft.id}/receipt`, "POST", { key });

    for (let i = 0; i < 20 && draft.ocrStatus === "pending"; i++) {
      await new Promise((done) => setTimeout(done, 1500));
      draft = await api<Expense>(`/expenses/${draft.id}`);
    }
    edit(draft);
    await load();
  });

  const submit = () => run(async () => {
    const parsed = createExpenseSchema.safeParse({ category,
      vendor: vendor.trim(),
      amountMinor: /^\d+(\.\d{1,2})?$/.test(amount) ? Math.round(Number(amount) * 100) : 0,
      currency,
      spentOn,
    });
    if (!parsed.success) throw new Error("Enter a vendor, an amount like 12.50 and a date like 2026-12-24.");
    const saved = await api<Expense>(draftId ? `/expenses/${draftId}` : "/expenses", draftId ? "PUT" : "POST", parsed.data);
    setDraftId(undefined);
    setVendor("");
    setAmount("");
    setSpentOn(today());
    await api(`/expenses/${saved.id}/submit`, "POST").finally(load);
  });

  if (signedIn === undefined) return <SafeAreaView style={s.screen}><Text>Loading...</Text></SafeAreaView>;

  if (!signedIn)
    return (
      <SafeAreaView style={s.screen}>
        <Text style={s.title}>Sign in to expenses</Text>
        <TextInput style={s.input} placeholder="Email" autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} />
        <TextInput style={s.input} placeholder="Password" secureTextEntry value={password} onChangeText={setPassword} />
        <Button title={busy ? "Signing in..." : "Sign in"} onPress={() => run(async () => {
          await signIn(email.trim(), password);
          setSignedIn(true);
        })} />
        <Text style={s.message}>{message}</Text>
      </SafeAreaView>
    );

  return (
    <SafeAreaView style={s.screen}>
      <FlatList
        data={items}
        keyExtractor={(x) => x.id}
        refreshing={busy}
        onRefresh={() => run(load)}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={s.form}>
            <Text style={s.title}>My expenses</Text>
            <Button title="Scan receipt" onPress={scan} />
            <TextInput style={s.input} placeholder="Vendor" value={vendor} onChangeText={setVendor} />
            <TextInput style={s.input} placeholder="Amount" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
            <Button title={`Currency: ${currency} (tap to change)`} onPress={() => setCurrency(currency === "NPR" ? "USD" : "NPR")} />
            <Button title={`Category: ${category} (tap to change)`} onPress={() => setCategory(categories[(categories.indexOf(category) + 1) % categories.length])} /><TextInput style={s.input} placeholder="Date (YYYY-MM-DD)" value={spentOn} onChangeText={setSpentOn} />
            <Button title={busy ? "Please wait..." : "Submit expense"} onPress={submit} />
            <Text style={s.message}>{message}</Text>
          </View>
        }
        ListEmptyComponent={<Text>No expenses yet. Scan your first receipt above.</Text>}
        ListFooterComponent={<Button title="Sign out" onPress={() => run(async () => {
          await signOut();
          setItems([]);
          setDraftId(undefined);
          setSignedIn(false);
        })} />}
        renderItem={({ item }) => (
          <View style={s.row}>
            <View style={{ flex: 1 }}>
              <Text style={s.vendor}>{item.vendor}</Text>
              <Text>{item.spentOn}, {item.status}</Text>
              {item.status === "draft" && <Button title="Finish" onPress={() => edit(item)} />}
            </View>
            <Text style={s.vendor}>{item.currency} {(item.amountMinor / 100).toFixed(2)}</Text>
          </View>
        )}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, padding: 20, gap: 12, backgroundColor: "#f7f9f8" },
  form: { gap: 10, marginBottom: 12 },
  title: { fontSize: 26, fontWeight: "700", color: "#13272f" },
  input: { borderWidth: 1, borderColor: "#c9d8d2", backgroundColor: "#fff", color: "#13272f", padding: 12, borderRadius: 4 },
  button: { backgroundColor: "#0e5e4c", padding: 14, borderRadius: 4, alignItems: "center", marginVertical: 4 },
  buttonText: { color: "#fff", fontWeight: "700" },
  message: { color: "#a23b2a" },
  row: { flexDirection: "row", paddingVertical: 14, borderBottomWidth: 1, borderColor: "#c9d8d2", gap: 12 },
  vendor: { fontSize: 16, fontWeight: "600", color: "#13272f" },
});
