import { createExpenseSchema, type ExpenseStatus } from "@repo/shared";
import { useCallback, useEffect, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { api, refresh, signIn, signOut } from "../api";
import { File } from "expo-file-system";
import { fetch as expoFetch } from "expo/fetch";
import * as ImagePicker from "expo-image-picker";

type Expense = { id: string; vendor: string; amountMinor: number; currency: string; spentOn: string; status: ExpenseStatus };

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
  const [spentOn, setSpentOn] = useState(today);
  const [items, setItems] = useState<Expense[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<string>();

  const takePhoto = () => run(async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new Error("Allow camera access to photograph receipts.");
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.4 });
    if (!result.canceled) setPhoto(result.assets[0].uri);
  });

  // The photo goes straight to storage; the API only signs and verifies.
  async function upload(id: string, uri: string) {
    const file = new File(uri);
    const { url, key } = await api<{ url: string; key: string }>(`/expenses/${id}/receipt-url`, "POST", { size: file.size });
    const res = await expoFetch(url, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: file });
    if (!res.ok) throw new Error("Photo upload failed. The expense was saved as a draft.");
    await api(`/expenses/${id}/receipt`, "POST", { key });
  }

  // Runs one action at a time and shows any error.
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await action(); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  const load = useCallback(async () => {
    setItems((await api<{ items: Expense[] }>("/expenses")).items);
  }, []);

  useEffect(() => {
    refresh().then(setSignedIn).catch((e) => { setError(e.message); setSignedIn(false); });
  }, []);
  useEffect(() => {
    if (signedIn) load().catch((e) => setError(e.message));
  }, [signedIn, load]);

  const add = () => run(async () => {
    const parsed = createExpenseSchema.safeParse({
      vendor: vendor.trim(),
      amountMinor: /^\d+(\.\d{1,2})?$/.test(amount) ? Math.round(Number(amount) * 100) : 0,
      currency: "USD",
      spentOn,
    });
    if (!parsed.success) throw new Error("Enter a vendor, an amount like 12.50 and a date like 2026-12-24.");
    const created = await api<Expense>("/expenses", "POST", parsed.data);
    setVendor("");
    setAmount(""); setPhoto(undefined); if (photo) await upload(created.id, photo).catch(async (e) => { await load(); throw e; });
    await api(`/expenses/${created.id}/submit`, "POST").finally(load);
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
        <Text style={s.error}>{error}</Text>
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
            <TextInput style={s.input} placeholder="Vendor" value={vendor} onChangeText={setVendor} />
            <TextInput style={s.input} placeholder="Amount (USD)" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
            <TextInput style={s.input} placeholder="Date (YYYY-MM-DD)" value={spentOn} onChangeText={setSpentOn} />
            <Button title={photo ? "Receipt added. Retake" : "Photograph receipt"} onPress={takePhoto} />
            <Button title={busy ? "Please wait..." : "Submit expense"} onPress={add} />
            <Text style={s.error}>{error}</Text>
          </View>
        }
        ListEmptyComponent={<Text>No expenses yet. Add your first one above.</Text>}
        ListFooterComponent={<Button title="Sign out" onPress={() => run(async () => {
          await signOut();
          setItems([]);
          setSignedIn(false);
        })} />}
        renderItem={({ item }) => (
          <View style={s.row}>
            <View style={{ flex: 1 }}>
              <Text style={s.vendor}>{item.vendor}</Text>
              <Text style={s.meta}>{item.spentOn}, {item.status}</Text>
              {item.status === "draft" && (
                <Button title="Submit" onPress={() => run(async () => {
                  await api(`/expenses/${item.id}/submit`, "POST");
                  await load();
                })} />
              )}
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
  error: { color: "#a23b2a" },
  row: { flexDirection: "row", paddingVertical: 14, borderBottomWidth: 1, borderColor: "#c9d8d2", gap: 12 },
  vendor: { fontSize: 16, fontWeight: "600", color: "#13272f" },
  meta: { color: "#4d646c" },
});
