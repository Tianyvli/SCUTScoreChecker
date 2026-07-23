using System;
using System.Runtime.InteropServices;

namespace SCUTScoreChecker.Services
{
    public sealed class CredentialStore
    {
        private const string Service = "SCUTScoreChecker";
        private const string User = "pushplus_token";
        private const uint Generic = 1;
        private const uint PersistEnterprise = 3;

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct Credential
        {
            public uint Flags, Type;
            public string TargetName, Comment;
            public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
            public uint CredentialBlobSize;
            public IntPtr CredentialBlob;
            public uint Persist, AttributeCount;
            public IntPtr Attributes;
            public string TargetAlias, UserName;
        }

        [DllImport("Advapi32.dll", EntryPoint = "CredReadW", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool CredRead(string target, uint type, uint flags, out IntPtr credential);
        [DllImport("Advapi32.dll", EntryPoint = "CredWriteW", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool CredWrite(ref Credential credential, uint flags);
        [DllImport("Advapi32.dll", SetLastError = true)] private static extern void CredFree(IntPtr buffer);

        public string GetPushPlusToken()
        {
            var value = Read(Service, User);
            return value ?? Read(User + "@" + Service, User);
        }

        public void SetPushPlusToken(string token)
        {
            if (string.IsNullOrWhiteSpace(token)) return;
            var bytes = System.Text.Encoding.Unicode.GetBytes(token);
            var blob = Marshal.AllocCoTaskMem(bytes.Length);
            try
            {
                Marshal.Copy(bytes, 0, blob, bytes.Length);
                var credential = new Credential { Type = Generic, TargetName = Service, UserName = User, CredentialBlob = blob, CredentialBlobSize = (uint)bytes.Length, Persist = PersistEnterprise, Comment = "SCUTScoreChecker PushPlus token" };
                if (!CredWrite(ref credential, 0)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
            }
            finally { Marshal.FreeCoTaskMem(blob); }
        }

        private static string Read(string target, string expectedUser)
        {
            if (!CredRead(target, Generic, 0, out var pointer)) return null;
            try
            {
                var credential = (Credential)Marshal.PtrToStructure(pointer, typeof(Credential));
                if (!string.Equals(credential.UserName, expectedUser, StringComparison.Ordinal)) return null;
                return credential.CredentialBlobSize == 0 ? "" : Marshal.PtrToStringUni(credential.CredentialBlob, (int)credential.CredentialBlobSize / 2);
            }
            finally { CredFree(pointer); }
        }
    }
}
