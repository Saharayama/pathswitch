import json
import pathlib
import xml.etree.ElementTree as ET
import zipfile
from os import chdir

chdir(pathlib.Path(__file__).resolve().parent)
p = json.loads(pathlib.Path("package.json").read_text(encoding="utf8"))
name = p["name"] + "-" + p["version"] + ".vsix"
manifest = f'''<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
<Metadata><Identity Language="ja-JP" Id="{p["name"]}" Version="{p["version"]}" Publisher="{p["publisher"]}"/>
<DisplayName>{p["displayName"]}</DisplayName><Description>{p["description"]}</Description>
<Tags>path</Tags><Categories>Other</Categories><Properties>
<Property Id="Microsoft.VisualStudio.Code.Engine" Value="{p["engines"]["vscode"]}"/>
<Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="ui"/>
</Properties></Metadata>
<Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation><Dependencies/>
<Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
<Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/></Assets></PackageManifest>'''
types = (
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + "".join(
        f'<Default Extension="{k}" ContentType="{v}"/>'
        for k, v in {
            "vsixmanifest": "text/xml",
            "js": "application/javascript",
            "json": "application/json",
            "md": "text/markdown",
        }.items()
    )
    + '<Override PartName="/extension/LICENSE" ContentType="text/plain"/>'
    + "</Types>"
)


def write_entry(archive, name, data):
    info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
    info.create_system = 3
    info.external_attr = 0o100644 << 16
    info.compress_type = zipfile.ZIP_STORED
    archive.writestr(info, data)


with zipfile.ZipFile(name, "w") as z:
    for k, v in [("extension.vsixmanifest", manifest), ("[Content_Types].xml", types)]:
        ET.fromstring(v)
        write_entry(z, k, v)
    for f in [
        "extension.js",
        "pathConverter.js",
        "package.json",
        "README.md",
        "LICENSE",
    ]:
        write_entry(z, "extension/" + f, pathlib.Path(f).read_bytes())
with zipfile.ZipFile(name) as z:
    assert z.testzip() is None and json.loads(z.read("extension/package.json")) == p
    assert z.read("extension/LICENSE") == pathlib.Path("LICENSE").read_bytes()
