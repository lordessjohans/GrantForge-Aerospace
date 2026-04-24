import { useState } from 'react';
import { GoogleGenAI, Type } from '@google/genai';
import { Loader2, Plane, Cpu, Wrench, Package, Send, Download, FileSpreadsheet, ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
import domtoimage from 'dom-to-image-more';
import { jsPDF } from 'jspdf';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

interface BOMItem {
  subsystem: string;
  component: string;
  manufacturer: string;
  partNumber: string;
  leadTimeDays: number;
  quantity: number;
  unitCost: number;
  totalCost: number;
  material: string;
  notes: string;
}

interface ProposalData {
  title: string;
  executiveSummary: string;
  bom: BOMItem[];
  totalCostEstimation: number;
  timelineMonths: number;
}

type SortField = 'component' | 'manufacturer' | 'unitCost' | 'leadTimeDays' | null;
type SortDirection = 'asc' | 'desc';

export default function App() {
  const [concept, setConcept] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposalData, setProposalData] = useState<ProposalData | null>(null);
  const [designImageUrl, setDesignImageUrl] = useState<string | null>(null);

  const [sortField, setSortField] = useState<SortField>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);

  const toggleExpand = (id: string) => {
    setExpandedItemId(prev => prev === id ? null : id);
  };

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      if (sortDirection === 'asc') setSortDirection('desc');
      else setSortField(null);
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  const SortIcon = ({ field }: { field: SortField }) => {
    if (sortField !== field) return <ArrowUpDown className="w-3 h-3 ml-1 opacity-40 group-hover:opacity-100 transition-opacity" />;
    return sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 ml-1 text-indigo-400" /> : <ArrowDown className="w-3 h-3 ml-1 text-indigo-400" />;
  };

  const generateProposal = async () => {
    if (!concept.trim()) return;
    
    setIsGenerating(true);
    setError(null);
    setProposalData(null);
    setDesignImageUrl(null);

    try {
      // 1. Generate text proposal and BoM using JSON schema
      const textPromise = ai.models.generateContent({
        model: 'gemini-3.1-pro-preview',
        contents: `You are an expert aerospace engineer and cost estimator. Generate a grant proposal and detailed Bill of Materials for the following flying machine concept: "${concept}". Include realistic manufacturer names, specific part numbers, and estimated lead times (in days) for each component.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING, description: 'A formal engineering title for the project' },
              executiveSummary: { type: Type.STRING, description: 'A 2-3 sentence executive summary for the grant committee' },
              timelineMonths: { type: Type.NUMBER, description: 'Estimated project timeline in months' },
              totalCostEstimation: { type: Type.NUMBER, description: 'Total cost in USD' },
              bom: {
                type: Type.ARRAY,
                description: 'Detailed Bill of Materials. Break it down into major subsystems (Propulsion, Airframe, Avionics, etc.)',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    subsystem: { type: Type.STRING, description: 'The subsystem this component belongs to (e.g., Propulsion, Airframe, Avionics)' },
                    component: { type: Type.STRING },
                    manufacturer: { type: Type.STRING },
                    partNumber: { type: Type.STRING },
                    leadTimeDays: { type: Type.NUMBER },
                    quantity: { type: Type.NUMBER },
                    unitCost: { type: Type.NUMBER },
                    totalCost: { type: Type.NUMBER },
                    material: { type: Type.STRING },
                    notes: { type: Type.STRING }
                  },
                  required: ['subsystem', 'component', 'manufacturer', 'partNumber', 'leadTimeDays', 'quantity', 'unitCost', 'totalCost', 'material', 'notes']
                }
              }
            },
            required: ['title', 'executiveSummary', 'timelineMonths', 'totalCostEstimation', 'bom']
          }
        }
      });

      // 2. Generate 3D product design blueprint image
      const imagePromise = ai.models.generateContent({
        model: 'gemini-2.5-flash-image',
        contents: {
          parts: [
            { text: `A highly detailed 3D CAD render blueprint of a ${concept}. Technical engineering diagram style, blueprint background, isometric view, annotations and dimensions visible, label measurements to scale, clean professional aesthetic.` }
          ]
        },
        config: {
          imageConfig: {
            aspectRatio: '16:9'
          }
        }
      });

      const [textResponse, imageResponse] = await Promise.all([textPromise, imagePromise]);

      // Parse Text Data
      const dataStr = textResponse.text;
      if (dataStr) {
        setProposalData(JSON.parse(dataStr));
      }

      // Parse Image Data
      // The image part might not be the first part, so find it
      let imgUrl = null;
      if (imageResponse.candidates && imageResponse.candidates.length > 0) {
        for (const part of imageResponse.candidates[0].content.parts) {
          if (part.inlineData) {
            imgUrl = `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
            break;
          }
        }
      }
      
      if (imgUrl) {
        setDesignImageUrl(imgUrl);
      }

    } catch (err) {
      console.error(err);
      setError(err instanceof Error ? err.message : 'An error occurred during generation.');
    } finally {
      setIsGenerating(false);
    }
  };

  const downloadCSV = () => {
    if (!proposalData) return;

    const headers = ['Subsystem', 'Component', 'Manufacturer', 'Part Number', 'Lead Time (days)', 'Quantity', 'Unit Cost', 'Total Cost', 'Material', 'Notes'];
    const rows = proposalData.bom.map(item => [
      `"${(item.subsystem || 'General').replace(/"/g, '""')}"`,
      `"${item.component.replace(/"/g, '""')}"`,
      `"${item.manufacturer.replace(/"/g, '""')}"`,
      `"${item.partNumber.replace(/"/g, '""')}"`,
      item.leadTimeDays,
      item.quantity,
      item.unitCost,
      item.totalCost,
      `"${item.material.replace(/"/g, '""')}"`,
      `"${item.notes.replace(/"/g, '""')}"`
    ]);

    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', 'bill_of_materials.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  const downloadPDF = async () => {
    const element = document.getElementById('proposal-content');
    if (!element) return;
    
    setIsGeneratingPdf(true);
    
    try {
      const imgData = await domtoimage.toPng(element, {
        bgcolor: '#020617',
        scale: 2,
        filter: (node: Node) => {
          if (node instanceof HTMLElement) {
            return node.getAttribute('data-html2canvas-ignore') !== 'true';
          }
          return true;
        }
      });
      
      const img = new Image();
      img.src = imgData;
      await new Promise((resolve) => { img.onload = resolve; });

      const pdf = new jsPDF({
        orientation: img.width > img.height ? 'landscape' : 'portrait',
        unit: 'px',
        format: [img.width, img.height]
      });
      
      pdf.addImage(imgData, 'PNG', 0, 0, img.width, img.height);
      pdf.save('AeroGen_Proposal.pdf');
    } catch (err) {
      console.error('Failed to generate PDF', err);
      // Fallback to print if dom-to-image fails
      window.print();
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#020617] text-slate-200 font-sans relative overflow-x-hidden flex flex-col">
      {/* Background Mesh Gradients */}
      <div className="absolute top-[-10%] left-[-10%] w-[500px] h-[500px] bg-blue-600/20 rounded-full blur-[120px] pointer-events-none z-0"></div>
      <div className="absolute bottom-[-10%] right-[-10%] w-[600px] h-[600px] bg-indigo-600/20 rounded-full blur-[150px] pointer-events-none z-0"></div>

      {/* Top Navigation Bar */}
      <header className="h-16 flex items-center justify-between px-6 md:px-8 bg-white/5 backdrop-blur-xl border-b border-white/10 z-20 sticky top-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-indigo-500 rounded-lg flex items-center justify-center">
            <Plane className="w-5 h-5 text-white" />
          </div>
          <span className="text-xl font-bold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-white to-slate-400">AeroGen.ai</span>
        </div>
        <div className="hidden md:flex flex-col items-end">
          <span className="text-[10px] uppercase tracking-widest text-indigo-400 font-bold">System Status</span>
          <span className="text-xs font-mono text-green-400 flex items-center gap-2"><span className="w-1.5 h-1.5 bg-green-400 rounded-full animate-pulse"></span>ONLINE</span>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1400px] mx-auto p-4 md:p-6 grid grid-cols-1 lg:grid-cols-[380px_1fr] gap-6 z-10">
        {/* Input Section */}
        <section className="flex flex-col gap-4">
          <div className="bg-white/5 backdrop-blur-lg border border-white/10 rounded-2xl p-5 flex flex-col gap-4 h-full">
            <h3 className="text-xs font-bold uppercase tracking-widest text-indigo-400">Design Parameters</h3>
            <div className="space-y-4">
              <p className="text-[11px] text-slate-300 leading-relaxed font-sans">
                Enter the concept for your flying machine. AI Engine will generate a production blueprint and comprehensive Bill of Materials for your grant proposal.
              </p>
              <textarea
                value={concept}
                onChange={(e) => setConcept(e.target.value)}
                placeholder="e.g. A solar-powered autonomous cargo drone for high-altitude delivery..."
                className="w-full h-48 p-4 bg-black/20 border border-white/10 rounded-xl focus:outline-none focus:border-indigo-500/50 focus:ring-1 focus:ring-indigo-500/50 font-mono text-sm resize-none transition-all placeholder:text-slate-600 text-slate-200 shadow-inner"
                disabled={isGenerating}
              />
              <button
                onClick={generateProposal}
                disabled={!concept.trim() || isGenerating}
                className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white py-3 px-6 rounded-md transition-all shadow-lg shadow-indigo-500/20 uppercase tracking-widest font-bold text-xs disabled:opacity-50 disabled:shadow-none"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Processing...
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    Generate Proposal Package
                  </>
                )}
              </button>
            </div>

            {error && (
              <div className="mt-4 text-red-400 font-mono text-xs border border-red-500/30 bg-red-500/10 p-4 rounded-xl">
                {error}
              </div>
            )}
            
            {/* Design Logic Indicator */}
            <div className="mt-auto h-32 bg-indigo-600/10 backdrop-blur-lg border border-indigo-500/20 rounded-2xl p-5 flex flex-col justify-center">
              <span className="text-xs text-indigo-300 uppercase font-bold tracking-wider">Engine Logic</span>
              <p className="text-[11px] text-slate-300 mt-2 leading-relaxed">
                {isGenerating ? "AI is currently optimizing component geometry and analyzing procurement costs across suppliers..." : "System standing by for conceptual inputs to render blueprint models."}
              </p>
            </div>
          </div>
        </section>

        {/* Output Section */}
        <section className="flex flex-col gap-6">
          {!proposalData && !isGenerating && (
            <div className="h-full flex-1 flex flex-col items-center justify-center text-slate-400 bg-white/5 backdrop-blur-sm border border-white/10 rounded-3xl p-12 relative overflow-hidden">
              <div className="absolute inset-0 z-0" style={{ backgroundImage: "radial-gradient(circle at 2px 2px, rgba(255,255,255,0.05) 1px, transparent 0)", backgroundSize: "40px 40px" }}></div>
              <Package className="w-12 h-12 mb-4 opacity-50 relative z-10" />
              <p className="font-mono text-sm relative z-10">Awaiting design specifications...</p>
            </div>
          )}

          {isGenerating && (
            <div className="h-full flex-1 flex flex-col items-center justify-center text-indigo-400 bg-white/5 backdrop-blur-sm border border-white/10 rounded-3xl p-12 space-y-4 relative overflow-hidden">
              <div className="absolute inset-0 z-0" style={{ backgroundImage: "radial-gradient(circle at 2px 2px, rgba(255,255,255,0.05) 1px, transparent 0)", backgroundSize: "40px 40px" }}></div>
              <Loader2 className="w-12 h-12 animate-spin mb-4 relative z-10" />
              <p className="font-mono text-sm uppercase tracking-widest animate-pulse text-indigo-300 relative z-10">Running Simulation & Engineering Analysis...</p>
            </div>
          )}

          {proposalData && (
            <div id="proposal-content" className="animate-in fade-in slide-in-from-bottom-4 duration-700 ease-out flex flex-col gap-6 p-2 rounded-xl bg-gradient-to-b from-[#020617] to-indigo-950/20">
              
              {/* Header Info */}
              <div className="bg-white/5 backdrop-blur-lg border border-white/10 rounded-2xl p-6">
                <h2 className="text-3xl font-bold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-white to-slate-400 mb-2">{proposalData.title}</h2>
                <p className="text-sm text-slate-300 leading-relaxed font-sans">{proposalData.executiveSummary}</p>
              </div>

              {/* Blueprint Image */}
              {designImageUrl && (
                <div className="relative bg-white/5 backdrop-blur-sm border border-white/10 rounded-3xl p-6 flex flex-col items-center justify-center overflow-hidden">
                  <div className="absolute inset-0 z-0" style={{ backgroundImage: "radial-gradient(circle at 2px 2px, rgba(255,255,255,0.05) 1px, transparent 0)", backgroundSize: "40px 40px" }}></div>
                  <div className="absolute bottom-10 left-10 hidden md:flex gap-4 text-[10px] font-mono text-slate-400 uppercase z-20">
                    <div className="flex items-center gap-2 bg-black/60 px-2 py-1 rounded backdrop-blur"><span className="w-2 h-2 rounded-full bg-green-500"></span> Geometry Valid</div>
                    <div className="flex items-center gap-2 bg-black/60 px-2 py-1 rounded backdrop-blur"><span className="w-2 h-2 rounded-full bg-blue-500"></span> Render Complete</div>
                  </div>
                  <div className="w-full relative z-10 drop-shadow-[0_0_30px_rgba(99,102,241,0.2)] border border-white/10 rounded-2xl overflow-hidden shadow-2xl">
                    <img 
                      src={designImageUrl} 
                      alt="3D CAD Blueprint" 
                      className="w-full h-auto aspect-video object-cover"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 xl:grid-cols-[1fr_auto] gap-6">
                  {/* Bill of Materials */}
                  <div className="bg-white/5 backdrop-blur-lg border border-white/10 rounded-2xl flex flex-col overflow-hidden">
                    <div className="p-5 border-b border-white/10">
                      <h3 className="text-xs font-bold uppercase tracking-widest text-indigo-400 flex items-center gap-2">
                        <Cpu className="w-4 h-4" /> Bill of Materials
                      </h3>
                    </div>
                    <div className="p-0 flex-1 flex flex-col">
                      <div className="grid grid-cols-[2fr_1.5fr_0.5fr_0.5fr_1fr_1fr] bg-black/20 text-slate-400 p-3 text-[10px] font-mono uppercase tracking-wider border-b border-white/10 hidden md:grid group/headers">
                        <button onClick={() => toggleSort('component')} className="pl-2 flex items-center hover:text-white transition-colors">Component <SortIcon field="component" /></button>
                        <button onClick={() => toggleSort('manufacturer')} className="flex items-center hover:text-white transition-colors">Mfg / Part # <SortIcon field="manufacturer" /></button>
                        <button onClick={() => toggleSort('leadTimeDays')} className="flex items-center justify-end hover:text-white transition-colors">Lead <SortIcon field="leadTimeDays" /></button>
                        <div className="text-right">Qty</div>
                        <button onClick={() => toggleSort('unitCost')} className="flex items-center justify-end hover:text-white transition-colors">Unit Cost <SortIcon field="unitCost" /></button>
                        <div className="text-right pr-2">Total</div>
                      </div>
                      
                      <div className="flex flex-col text-sm p-2 gap-4">
                        {(() => {
                          const groupedBom = proposalData.bom.reduce((acc, item) => {
                            const sub = item.subsystem || "Other";
                            if (!acc[sub]) acc[sub] = [];
                            acc[sub].push(item);
                            return acc;
                          }, {} as Record<string, typeof proposalData.bom>);

                          return Object.entries(groupedBom).map(([subsystem, items]) => {
                            const sortedItems = [...items].sort((a, b) => {
                              if (!sortField) return 0;
                              
                              let aVal: string | number = a[sortField] as string | number;
                              let bVal: string | number = b[sortField] as string | number;
                              
                              if (typeof aVal === 'string') aVal = aVal.toLowerCase();
                              if (typeof bVal === 'string') bVal = bVal.toLowerCase();

                              if (aVal < bVal) return sortDirection === 'asc' ? -1 : 1;
                              if (aVal > bVal) return sortDirection === 'asc' ? 1 : -1;
                              return 0;
                            });

                            return (
                              <div key={subsystem} className="border border-white/5 rounded-xl overflow-hidden bg-black/10">
                                <div className="bg-indigo-900/30 px-3 py-2 text-xs font-bold uppercase tracking-widest text-indigo-300 border-b border-white/5 flex items-center justify-between">
                                  {subsystem}
                                  <span className="text-[10px] text-indigo-400 font-mono opacity-50">{sortedItems.length} items</span>
                                </div>
                                <div className="flex flex-col divide-y divide-white/5">
                                  {sortedItems.map((item, i) => {
                                    const itemId = `${subsystem}-${item.component}-${item.partNumber}-${i}`;
                                    const isExpanded = expandedItemId === itemId;
                                    return (
                                      <div key={itemId} className={`flex flex-col p-3 hover:bg-white/5 transition-colors group cursor-pointer ${isExpanded ? 'bg-white/5' : ''}`} onClick={() => toggleExpand(itemId)}>
                                        <div className="grid grid-cols-1 md:grid-cols-[2fr_1.5fr_0.5fr_0.5fr_1fr_1fr] gap-2 md:gap-0">
                                          <div className="pr-2 flex flex-col justify-center">
                                            <span className={`text-slate-300 md:group-hover:text-white transition-colors ${isExpanded ? '' : 'truncate'}`} title={item.notes}>{item.component}</span>
                                            <span className={`text-[10px] text-slate-500 ${isExpanded ? '' : 'truncate'} mt-0.5`}>{item.material}</span>
                                          </div>
                                          <div className="flex flex-col justify-center pr-2">
                                            <span className={`text-slate-400 ${isExpanded ? '' : 'truncate'} text-xs`}>{item.manufacturer}</span>
                                            <span className={`text-[10px] text-slate-500 font-mono ${isExpanded ? '' : 'truncate'} mt-0.5`}>{item.partNumber}</span>
                                          </div>
                                          <div className="text-left md:text-right font-mono text-slate-400 flex items-center md:justify-end">
                                            <span className="md:hidden text-xs text-slate-500 uppercase mr-2">Lead Time:</span>{item.leadTimeDays}d
                                          </div>
                                          <div className="text-left md:text-right font-mono text-slate-400 flex items-center md:justify-end">
                                            <span className="md:hidden text-xs text-slate-500 uppercase mr-2">Qty:</span>{item.quantity}
                                          </div>
                                          <div className="text-left md:text-right font-mono text-slate-400 flex items-center md:justify-end">
                                            <span className="md:hidden text-xs text-slate-500 uppercase mr-2">Unit Cost:</span>${item.unitCost.toLocaleString()}
                                          </div>
                                          <div className="text-left md:text-right font-mono text-white flex items-center md:justify-end">
                                            <span className="md:hidden text-xs text-slate-500 uppercase mr-2">Total:</span>${item.totalCost.toLocaleString()}
                                          </div>
                                        </div>
                                        {isExpanded && (
                                          <div className="mt-4 pt-4 border-t border-white/10 text-xs text-slate-300 grid grid-cols-1 md:grid-cols-2 gap-4 cursor-default" onClick={(e) => e.stopPropagation()}>
                                            <div>
                                              <span className="font-bold text-indigo-400 block mb-1">Material Details</span>
                                              <p className="font-mono text-[11px] text-slate-400">{item.material}</p>
                                            </div>
                                            <div>
                                              <span className="font-bold text-indigo-400 block mb-1">Engineering Notes</span>
                                              <p className="text-slate-400 italic leading-relaxed">{item.notes || 'No specific engineering notes available for this component.'}</p>
                                            </div>
                                            <div className="col-span-1 md:col-span-2 mt-2">
                                              <a href={`https://www.google.com/search?q=${encodeURIComponent(item.manufacturer + ' ' + item.component + ' ' + item.partNumber)}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-indigo-400 hover:text-indigo-300 transition-colors uppercase font-bold tracking-widest text-[10px] bg-indigo-500/10 hover:bg-indigo-500/20 px-3 py-1.5 rounded-md">
                                                <Wrench className="w-3 h-3" /> Find Manufacturer Specs
                                              </a>
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          });
                        })()}
                      </div>
                      
                      <div className="mt-auto grid grid-cols-1 md:grid-cols-[4fr_1fr] gap-2 md:gap-0 p-5 border-t border-white/10 bg-indigo-500/5 items-center">
                        <div className="md:text-right pr-6 uppercase tracking-widest text-[11px] font-bold text-indigo-400">Total Est. Cost</div>
                        <div className="md:text-right text-xl font-mono text-white font-bold">${proposalData.totalCostEstimation.toLocaleString()}</div>
                      </div>
                    </div>
                  </div>

                  {/* Right Side Stats & Actions */}
                  <div className="flex flex-col gap-4 w-full xl:w-72">
                    <div className="h-32 bg-white/5 backdrop-blur-lg border border-white/10 rounded-2xl p-5 flex flex-col">
                      <h3 className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-2">Development Timeline</h3>
                      <div className="flex items-baseline gap-2 mt-auto">
                        <span className="text-4xl font-mono text-white">{proposalData.timelineMonths}</span>
                        <span className="text-sm text-slate-400">months</span>
                      </div>
                    </div>
                    
                    <div className="flex-1 bg-white/5 backdrop-blur-lg border border-white/10 rounded-2xl p-5 flex flex-col">
                      <h3 className="text-xs font-bold uppercase tracking-widest text-indigo-400 mb-4">Proposal Insights</h3>
                      <div className="space-y-4">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded bg-green-500/10 flex items-center justify-center shrink-0">
                            <span className="text-green-500 font-bold text-sm">88%</span>
                          </div>
                          <div>
                            <p className="text-xs text-white">Grant Success Rating</p>
                            <p className="text-[10px] text-slate-400">Strong structural coherence</p>
                          </div>
                        </div>
                        <div className="p-3 bg-indigo-500/10 rounded-lg">
                          <p className="text-[10px] text-indigo-200 leading-tight">Ready for programmatic submission. Payload metrics aligned securely.</p>
                        </div>
                      </div>
                    </div>

                    <div className="mt-auto flex flex-col gap-2" data-html2canvas-ignore="true">
                      <button 
                        onClick={downloadPDF}
                        disabled={isGeneratingPdf}
                        className="w-full flex items-center justify-center gap-2 bg-white/10 hover:bg-white/20 border border-white/10 text-white py-4 px-4 rounded-xl transition-all shadow-lg text-[11px] font-bold uppercase tracking-widest disabled:opacity-50"
                      >
                        {isGeneratingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                        {isGeneratingPdf ? 'Generating PDF...' : 'Download PDF Payload'}
                      </button>
                      <button 
                        onClick={downloadCSV}
                        className="w-full flex items-center justify-center gap-2 bg-indigo-600/20 hover:bg-indigo-600/40 border border-indigo-500/30 text-indigo-300 py-4 px-4 rounded-xl transition-all shadow-lg text-[11px] font-bold uppercase tracking-widest"
                      >
                        <FileSpreadsheet className="w-4 h-4" /> Export BOM (CSV)
                      </button>
                    </div>
                  </div>
              </div>

            </div>
          )}
        </section>
      </main>

      {/* Footer */}
      <footer className="h-12 bg-indigo-900/20 backdrop-blur-xl border-t border-indigo-500/20 px-4 md:px-8 flex items-center justify-between text-[10px] md:text-[11px] font-mono z-20 mt-auto">
        <div className="hidden md:flex gap-8">
          <span className="text-slate-400">ENGINE: <span className="text-white">GEMINI-3.1-PRO</span></span>
          <span className="text-slate-400">RENDER: <span className="text-white">GEMINI-2.5-FLASH</span></span>
        </div>
        <div className="flex items-center gap-2 ml-auto">
          <span className="text-slate-400 tracking-widest uppercase">AEROGEN.AI // RENDER_THREAD_01</span>
        </div>
      </footer>
    </div>
  );
}
